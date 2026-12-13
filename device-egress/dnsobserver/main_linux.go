package main

import (
	"bufio"
	"bytes"
	"context"

	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var setName = regexp.MustCompile(`^device_egress_hp_dns_[0-9a-f]{16}$`)

func readBindings(path string) (map[netip.Addr]upstream, string, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	defer file.Close()
	clients := make(map[netip.Addr]upstream)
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
			resolver, e := netip.ParseAddr(fields[4])
			if e != nil || !resolver.Is4() || !strings.HasPrefix(fields[5], "wg_egress") {
				return nil, "", fmt.Errorf("invalid tunnel resolver")
			}
			clients[ip] = upstream{fields[5], resolver.String() + ":53"}
		}
		if len(fields) == 3 && fields[0] == "set" && setName.MatchString(fields[1]) {
			set = fields[1]
			break
		}
	}
	return clients, set, reader.Err()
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
	return serve(*iface, clients, dispatcher{domains, exchange, func(ip netip.Addr, a map[netip.Addr]uint32) error { return remember(set, ip, a) }})
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
