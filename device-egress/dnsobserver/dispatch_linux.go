package main

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/netip"
	"strings"
	"syscall"
	"time"

	"golang.org/x/net/dns/dnsmessage"
	"golang.org/x/sys/unix"
)

type upstream struct{ device, address string }
type dispatcher struct {
	domains suffixes
	send    func(string, upstream, []byte) ([]byte, error)
	publish func(netip.Addr, map[netip.Addr]uint32) error
}

func (d dispatcher) answer(network string, client netip.Addr, target upstream, request []byte) []byte {
	var q dnsmessage.Message
	if q.Unpack(request) != nil || q.Response || q.OpCode != 0 || len(q.Questions) != 1 {
		return nil
	}
	question := q.Questions[0]
	name := normalizeName(question.Name.String())
	hp := d.domains.matches(name)
	if hp {
		target = upstream{"lo", "127.0.0.1:5333"}
	}
	fail := func() []byte {
		m := dnsmessage.Message{Header: dnsmessage.Header{ID: q.ID, Response: true, RecursionDesired: q.RecursionDesired, RecursionAvailable: true, RCode: dnsmessage.RCodeServerFailure}, Questions: q.Questions}
		b, _ := m.Pack()
		return b
	}
	wire, err := d.send(network, target, request)
	var a dnsmessage.Message
	if err != nil || a.Unpack(wire) != nil || !a.Response || a.ID != q.ID || a.OpCode != 0 || len(a.Questions) != 1 {
		return fail()
	}
	got := a.Questions[0]
	if got.Type != question.Type || got.Class != question.Class || !strings.EqualFold(got.Name.String(), question.Name.String()) {
		return fail()
	}
	// Install the per-client decision before the client can open its first connection.
	if hp && !a.Truncated && a.RCode == dnsmessage.RCodeSuccess && question.Class == dnsmessage.ClassINET {
		ips := matchedAddresses(name, a.Answers)
		if len(ips) > 0 && d.publish(client, ips) != nil {
			return fail()
		}
	}
	return wire
}

func bindDevice(dev string) func(string, string, syscall.RawConn) error {
	return func(_, _ string, c syscall.RawConn) error {
		var bindErr error
		if err := c.Control(func(fd uintptr) { bindErr = unix.BindToDevice(int(fd), dev) }); err != nil {
			return err
		}
		return bindErr
	}
}

func readTCP(c net.Conn) ([]byte, error) {
	var prefix [2]byte
	if _, err := io.ReadFull(c, prefix[:]); err != nil {
		return nil, err
	}
	n := binary.BigEndian.Uint16(prefix[:])
	if n < 12 {
		return nil, errors.New("short DNS message")
	}
	b := make([]byte, n)
	_, err := io.ReadFull(c, b)
	return b, err
}
func writeTCP(c net.Conn, b []byte) error {
	_, err := c.Write(append(binary.BigEndian.AppendUint16(nil, uint16(len(b))), b...))
	return err
}

func exchange(network string, u upstream, b []byte) ([]byte, error) {
	deadline := time.Now().Add(4 * time.Second)
	dial := net.Dialer{Deadline: deadline, Control: bindDevice(u.device)}
	c, err := dial.Dial(network, u.address)
	if err != nil {
		return nil, err
	}
	defer c.Close()
	c.SetDeadline(deadline)
	if network == "tcp4" {
		if err = writeTCP(c, b); err != nil {
			return nil, err
		}
		return readTCP(c)
	}
	if _, err = c.Write(b); err != nil {
		return nil, err
	}
	data := make([]byte, 65535)
	n, err := c.Read(data)
	return data[:n], err
}

func serve(iface string, clients map[netip.Addr]upstream, d dispatcher) error {
	cfg := net.ListenConfig{Control: bindDevice(iface)}
	ctx := context.Background()
	const addr = "0.0.0.0:5354"
	udp, err := cfg.ListenPacket(ctx, "udp4", addr)
	if err != nil {
		return err
	}
	defer udp.Close()
	tcp, err := cfg.Listen(ctx, "tcp4", addr)
	if err != nil {
		return err
	}
	defer tcp.Close()
	failures := make(chan error, 2)
	go func() {
		slots := make(chan struct{}, 64)
		buf := make([]byte, 65535)
		for {
			n, remote, e := udp.ReadFrom(buf)
			if e != nil {
				failures <- e
				return
			}
			ip := remote.(*net.UDPAddr).AddrPort().Addr().Unmap()
			target, ok := clients[ip]
			if !ok {
				continue
			}
			select {
			case slots <- struct{}{}:
				query := append([]byte(nil), buf[:n]...)
				go func() {
					defer func() { <-slots }()
					if result := d.answer("udp4", ip, target, query); len(result) > 0 {
						udp.WriteTo(result, remote)
					}
				}()
			default:
			}
		}
	}()
	go func() {
		slots := make(chan struct{}, 24)
		for {
			c, e := tcp.Accept()
			if e != nil {
				failures <- e
				return
			}
			ip := c.RemoteAddr().(*net.TCPAddr).AddrPort().Addr().Unmap()
			target, ok := clients[ip]
			if !ok {
				c.Close()
				continue
			}
			select {
			case slots <- struct{}{}:
				go func() {
					defer func() { c.Close(); <-slots }()
					for {
						c.SetDeadline(time.Now().Add(12 * time.Second))
						query, e := readTCP(c)
						if e != nil {
							return
						}
						result := d.answer("tcp4", ip, target, query)
						if len(result) == 0 || writeTCP(c, result) != nil {
							return
						}
					}
				}()
			default:
				c.Close()
			}
		}
	}()
	return <-failures
}
