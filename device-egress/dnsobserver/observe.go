package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/netip"
	"strings"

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
				if !ip.IsPrivate() && ip.IsGlobalUnicast() {
					result[ip] = max(5, lifetime)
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
