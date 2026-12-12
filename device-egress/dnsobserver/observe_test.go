package main

import (
	"net/netip"
	"strings"
	"testing"
	"time"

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
	resolver := netip.MustParseAddr("192.0.2.53")
	mac := [6]byte{2, 1, 1, 1, 1, 1}
	o := observer{domains: domains, clients: map[netip.Addr][6]byte{client: mac}, pending: make(map[queryKey]query)}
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
	query := dnsPacket{src: client, dst: resolver, srcPort: 10024, dstPort: 53, srcMAC: mac, payload: pack()}
	reply := dnsPacket{src: resolver, dst: client, srcPort: 53, dstPort: 10024, dstMAC: mac}
	answer := [4]byte{203, 0, 113, 94}
	message.Response = true
	message.Answers = []dnsmessage.Resource{
		{Header: dnsmessage.ResourceHeader{Name: alias, Class: dnsmessage.ClassINET, TTL: 120}, Body: &dnsmessage.AResource{A: answer}},
		{Header: dnsmessage.ResourceHeader{Name: name, Class: dnsmessage.ClassINET, TTL: 30}, Body: &dnsmessage.CNAMEResource{CNAME: alias}},
		{Header: dnsmessage.ResourceHeader{Name: dnsmessage.MustNewName("unrelated.test."), Class: dnsmessage.ClassINET, TTL: 120}, Body: &dnsmessage.AResource{A: [4]byte{203, 0, 113, 95}}},
	}
	reply.payload = pack()
	now := time.Now()
	if _, addresses := o.inspect(reply, now); len(addresses) != 0 {
		t.Fatal("unsolicited answer was learned")
	}
	o.inspect(query, now)
	wrongPort := reply
	wrongPort.dstPort++
	if _, addresses := o.inspect(wrongPort, now); len(addresses) != 0 {
		t.Fatal("answer for a different socket was learned")
	}
	source, addresses := o.inspect(reply, now)
	if source != client || len(addresses) != 1 || addresses[netip.AddrFrom4(answer)] != 30 {
		t.Fatalf("unexpected association: %s %v", source, addresses)
	}
	o.inspect(query, now)
	if _, addresses := o.inspect(reply, now.Add(11*time.Second)); len(addresses) != 0 {
		t.Fatal("expired query was accepted")
	}
}
