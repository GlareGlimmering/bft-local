package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"golang.org/x/sys/unix"
)

var setName = regexp.MustCompile(`^device_egress_hp_dns_[0-9a-f]{16}$`)

func readBindings(path string) (map[netip.Addr][6]byte, string, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	defer file.Close()
	clients := make(map[netip.Addr][6]byte)
	var set string
	reader := bufio.NewScanner(file)
	for reader.Scan() {
		fields := strings.Fields(reader.Text())
		if len(fields) == 8 && fields[0] == "#" && fields[1] == "device-egress-binding" && fields[7] == "geoip" {
			ip, ipErr := netip.ParseAddr(fields[2])
			mac, macErr := hex.DecodeString(strings.ReplaceAll(fields[3], ":", ""))
			if ipErr != nil || !ip.Is4() || macErr != nil || len(mac) != 6 {
				return nil, "", fmt.Errorf("invalid HP binding")
			}
			clients[ip] = [6]byte(mac)
		}
		if len(fields) == 3 && fields[0] == "set" && setName.MatchString(fields[1]) {
			set = fields[1]
			break
		}
	}
	return clients, set, reader.Err()
}

func openCapture(interfaceName string) (int, error) {
	iface, err := net.InterfaceByName(interfaceName)
	if err != nil {
		return -1, err
	}
	// ETH_P_ALL captures both ingress and egress. The socket filter narrows the traffic immediately.
	protocol := binary.NativeEndian.Uint16([]byte{0, unix.ETH_P_ALL})
	fd, err := unix.Socket(unix.AF_PACKET, unix.SOCK_RAW|unix.SOCK_CLOEXEC, int(protocol))
	if err != nil {
		return -1, err
	}
	if err := unix.Bind(fd, &unix.SockaddrLinklayer{Protocol: protocol, Ifindex: iface.Index}); err != nil {
		unix.Close(fd)
		return -1, err
	}
	// Ethernet/IPv4, UDP, unfragmented, either port 53. A zero-byte verdict drops only the capture copy.
	filter := []unix.SockFilter{
		{Code: 0x28, K: 12}, {Code: 0x15, Jf: 11, K: 0x0800},
		{Code: 0x30, K: 23}, {Code: 0x15, Jf: 9, K: 17},
		{Code: 0x28, K: 20}, {Code: 0x45, Jt: 7, K: 0x3fff},
		{Code: 0xb1, K: 14},
		{Code: 0x48, K: 14}, {Code: 0x15, Jt: 3, K: 53},
		{Code: 0x48, K: 16}, {Code: 0x15, Jt: 1, K: 53},
		{Code: 0x06, K: 0}, {Code: 0x06, K: 65535}, {Code: 0x06, K: 0},
	}
	program := unix.SockFprog{Len: uint16(len(filter)), Filter: &filter[0]}
	if err := unix.SetsockoptSockFprog(fd, unix.SOL_SOCKET, unix.SO_ATTACH_FILTER, &program); err != nil {
		unix.Close(fd)
		return -1, err
	}
	return fd, nil
}

func remember(set string, client netip.Addr, addresses map[netip.Addr]uint32) error {
	var erase, insert []string
	for ip, ttl := range addresses {
		element := fmt.Sprintf("%s . %s", client, ip)
		erase = append(erase, element)
		insert = append(insert, fmt.Sprintf("%s timeout %ds", element, ttl))
	}
	input := fmt.Sprintf("destroy element inet fw4 %s { %s }\nadd element inet fw4 %s { %s }\n",
		set, strings.Join(erase, ", "), set, strings.Join(insert, ", "))
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "/usr/sbin/nft", "-f", "-")
	command.Stdin = bytes.NewBufferString(input)
	_, err := command.CombinedOutput()
	return err
}

func run() error {
	binding := flag.String("bindings", "/etc/nftables.d/86-device-egress-shared.nft", "BFT bindings file")
	rules := flag.String("rules", "/etc/homeproxy/geosite.srs", "HomeProxy GeoSite rule set")
	iface := flag.String("interface", "br-lan", "LAN bridge")
	flag.Parse()
	clients, set, err := readBindings(*binding)
	if err != nil {
		return err
	}
	if len(clients) == 0 || set == "" {
		return nil
	}
	work, err := os.MkdirTemp("", "bft-geosite-")
	if err != nil {
		return err
	}
	decompiled := filepath.Join(work, "rules.json")
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	err = exec.CommandContext(ctx, "sing-box", "rule-set", "decompile", "-o", decompiled, *rules).Run()
	cancel()
	if err != nil {
		os.RemoveAll(work)
		return fmt.Errorf("could not decompile the HomeProxy GeoSite rule set: %w", err)
	}
	source, err := os.Open(decompiled)
	os.RemoveAll(work)
	if err != nil {
		return err
	}
	domains, err := loadSuffixes(source)
	source.Close()
	if err != nil {
		return err
	}
	fd, err := openCapture(*iface)
	if err != nil {
		return err
	}
	defer unix.Close(fd)
	o := observer{domains: domains, clients: clients, pending: make(map[queryKey]query)}
	frame := make([]byte, 65536)
	var nextLog time.Time
	for {
		n, _, err := unix.Recvfrom(fd, frame, 0)
		if err == unix.EINTR {
			continue
		}
		if err != nil {
			return err
		}
		packet, ok := decodeFrame(frame[:n])
		if !ok {
			continue
		}
		now := time.Now()
		client, addresses := o.inspect(packet, now)
		if len(addresses) != 0 {
			if err := remember(set, client, addresses); err != nil && now.After(nextLog) {
				log.Print("could not update the GeoSite destination set")
				nextLog = now.Add(time.Minute)
			}
		}
	}
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
