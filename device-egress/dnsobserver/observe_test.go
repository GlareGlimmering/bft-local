package main

import (
	"errors"
	"net/netip"
	"strings"
	"testing"

	"golang.org/x/net/dns/dnsmessage"
)

func TestObserveMatchedAnswer(t *testing.T) {
	domains, err := loadSuffixes(strings.NewReader(`{"rules":[{"domain_suffix":["example.test"]}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if domains.matches("notexample.test") || !domains.matches("my.example.test") {
		t.Fatal("suffix must match on a label boundary")
	}
	client := netip.MustParseAddr("192.0.2.10")
	name := dnsmessage.MustNewName("My.Example.Test.")
	alias := dnsmessage.MustNewName("cdn.other.test.")
	message := dnsmessage.Message{
		Header:    dnsmessage.Header{ID: 734},
		Questions: []dnsmessage.Question{{Name: name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET}},
	}
	pack := func() []byte {
		t.Helper()
		data, err := message.Pack()
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	query := pack()
	answer := [4]byte{203, 0, 113, 94}
	message.Response = true
	message.Answers = []dnsmessage.Resource{
		{Header: dnsmessage.ResourceHeader{Name: alias, Class: dnsmessage.ClassINET, TTL: 120}, Body: &dnsmessage.AResource{A: answer}},
		{Header: dnsmessage.ResourceHeader{Name: name, Class: dnsmessage.ClassINET, TTL: 30}, Body: &dnsmessage.CNAMEResource{CNAME: alias}},
		{Header: dnsmessage.ResourceHeader{Name: dnsmessage.MustNewName("unrelated.test."), Class: dnsmessage.ClassINET, TTL: 120}, Body: &dnsmessage.AResource{A: [4]byte{203, 0, 113, 95}}},
	}
	reply := pack()
	tunnel := upstream{"wg_egress2", "192.0.2.53:53"}
	want := upstream{"lo", "127.0.0.1:5333"}
	calls := 0
	d := dispatcher{domains, func(_ string, u upstream, _ []byte) ([]byte, error) {
		if u != want {
			t.Fatalf("wrong destination %v", u)
		}
		return reply, nil
	}, func(source netip.Addr, addresses map[netip.Addr]uint32) error {
		calls++
		if source != client || len(addresses) != 1 || addresses[netip.AddrFrom4(answer)] != 30 {
			t.Fatal(addresses)
		}
		return nil
	}}
	for _, proto := range []string{"udp4", "tcp4"} {
		if string(d.answer(proto, client, tunnel, query)) != string(reply) {
			t.Fatal("answer changed")
		}
	}
	if calls != 2 {
		t.Fatal(calls)
	}
	d.publish = func(netip.Addr, map[netip.Addr]uint32) error { return errors.New("nft failure") }
	checkFail := func() {
		var response dnsmessage.Message
		if response.Unpack(d.answer("udp4", client, tunnel, query)) != nil || response.RCode != dnsmessage.RCodeServerFailure {
			t.Fatal("expected SERVFAIL")
		}
	}
	checkFail()
	domains = suffixes{}
	d.domains = domains
	want = tunnel
	if string(d.answer("udp4", client, tunnel, query)) != string(reply) {
		t.Fatal("nonmatch")
	}
	reply[0] ^= 1
	checkFail()
	d.send = func(_ string, u upstream, _ []byte) ([]byte, error) {
		if u != tunnel {
			t.Fatal("fallback")
		}
		return nil, errors.New("down")
	}
	checkFail()
}
