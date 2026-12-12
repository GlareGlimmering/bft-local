package main

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/netip"
	"strings"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

type suffixes map[string]struct{}

func loadSuffixes(reader io.Reader) (suffixes, error) {
	var source struct {
		Rules []map[string]json.RawMessage
	}
	if err := json.NewDecoder(reader).Decode(&source); err != nil {
		return nil, err
	}
	set := make(suffixes)
	for _, rule := range source.Rules {
		var domains []string
		if len(rule) != 1 || json.Unmarshal(rule["domain_suffix"], &domains) != nil {
			return nil, fmt.Errorf("expected GeoSite domain_suffix rules")
		}
		for _, domain := range domains {
			if name := normalizeName(domain); name != "" {
				set[name] = struct{}{}
			}
		}
	}
	if len(set) == 0 {
		return nil, fmt.Errorf("empty GeoSite rule set")
	}
	return set, nil
}

func normalizeName(name string) string {
	return strings.TrimSuffix(strings.ToLower(name), ".")
}

func (s suffixes) matches(name string) bool {
	for {
		if _, found := s[name]; found {
			return true
		}
		_, rest, more := strings.Cut(name, ".")
		if !more {
			return false
		}
		name = rest
	}
}

type dnsPacket struct {
	src, dst         netip.Addr
	srcPort, dstPort uint16
	srcMAC, dstMAC   [6]byte
	payload          []byte
}

func decodeFrame(frame []byte) (dnsPacket, bool) {
	var packet dnsPacket
	if len(frame) < 42 || binary.BigEndian.Uint16(frame[12:14]) != 0x0800 {
		return packet, false
	}
	ip := frame[14:]
	header := int(ip[0]&15) * 4
	size := int(binary.BigEndian.Uint16(ip[2:4]))
	if ip[0]>>4 != 4 || ip[9] != 17 || binary.BigEndian.Uint16(ip[6:8])&0x3fff != 0 ||
		header < 20 || size < header+8 || size > len(ip) {
		return packet, false
	}
	udp := ip[header:size]
	size = int(binary.BigEndian.Uint16(udp[4:6]))
	if size < 8 || size > len(udp) {
		return packet, false
	}
	packet.srcPort = binary.BigEndian.Uint16(udp[:2])
	packet.dstPort = binary.BigEndian.Uint16(udp[2:4])
	if packet.srcPort != 53 && packet.dstPort != 53 {
		return packet, false
	}
	packet.src = netip.AddrFrom4([4]byte(ip[12:16]))
	packet.dst = netip.AddrFrom4([4]byte(ip[16:20]))
	packet.srcMAC = [6]byte(frame[6:12])
	packet.dstMAC = [6]byte(frame[:6])
	packet.payload = udp[8:size]
	return packet, true
}

type queryKey struct {
	client, resolver netip.Addr
	port, id         uint16
}

type query struct {
	name    string
	expires time.Time
}

type observer struct {
	domains suffixes
	clients map[netip.Addr][6]byte
	pending map[queryKey]query
	sweep   time.Time
}

func (o *observer) inspect(packet dnsPacket, now time.Time) (netip.Addr, map[netip.Addr]uint32) {
	var empty netip.Addr
	src, srcBound := o.clients[packet.src]
	dst, dstBound := o.clients[packet.dst]
	if (!srcBound || src != packet.srcMAC) && (!dstBound || dst != packet.dstMAC) {
		return empty, nil
	}
	var message dnsmessage.Message
	if message.Unpack(packet.payload) != nil || message.OpCode != 0 || len(message.Questions) != 1 {
		return empty, nil
	}
	question := message.Questions[0]
	if question.Type != dnsmessage.TypeA || question.Class != dnsmessage.ClassINET {
		return empty, nil
	}
	name := normalizeName(question.Name.String())
	if !o.domains.matches(name) {
		return empty, nil
	}
	if !message.Response {
		if mac, bound := o.clients[packet.src]; packet.dstPort != 53 || !bound || mac != packet.srcMAC {
			return empty, nil
		}
		if now.After(o.sweep) {
			for key, value := range o.pending {
				if !now.Before(value.expires) {
					delete(o.pending, key)
				}
			}
			o.sweep = now.Add(time.Second)
		}
		if len(o.pending) < 2048 {
			key := queryKey{packet.src, packet.dst, packet.srcPort, message.ID}
			o.pending[key] = query{name, now.Add(10 * time.Second)}
		}
		return empty, nil
	}
	if mac, bound := o.clients[packet.dst]; packet.srcPort != 53 || !bound || mac != packet.dstMAC {
		return empty, nil
	}
	key := queryKey{packet.dst, packet.src, packet.dstPort, message.ID}
	request, found := o.pending[key]
	if !found || request.name != name || !now.Before(request.expires) {
		return empty, nil
	}
	delete(o.pending, key)
	if message.Truncated || message.RCode != dnsmessage.RCodeSuccess {
		return empty, nil
	}
	return packet.dst, matchedAddresses(name, message.Answers)
}

func matchedAddresses(name string, answers []dnsmessage.Resource) map[netip.Addr]uint32 {
	result := make(map[netip.Addr]uint32)
	ttl := uint32(600)
	for hops := 0; hops < 16; hops++ {
		var alias string
		for _, answer := range answers {
			if normalizeName(answer.Header.Name.String()) != name || answer.Header.Class != dnsmessage.ClassINET {
				continue
			}
			lifetime := min(ttl, answer.Header.TTL)
			switch value := answer.Body.(type) {
			case *dnsmessage.CNAMEResource:
				alias = normalizeName(value.CNAME.String())
				ttl = lifetime
			case *dnsmessage.AResource:
				ip := netip.AddrFrom4(value.A)
				if lifetime > 0 && !ip.IsPrivate() && ip.IsGlobalUnicast() {
					result[ip] = lifetime
				}
			}
		}
		if alias == "" || alias == name {
			break
		}
		name = alias
	}
	return result
}
