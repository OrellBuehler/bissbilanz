package zipfile

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

type data struct {
	Kind   string `json:"kind"`
	Length int    `json:"length"`
	Seed   uint32 `json:"seed"`
}

// The same bytes are made in tools/vectors/zipfile.ts.
func (d data) bytes() []byte {
	seed := d.Seed
	next := func() float64 {
		seed += 0x6d2b79f5
		t := (seed ^ seed>>15) * (1 | seed)
		t = (t + (t^t>>7)*(61|t)) ^ t
		return float64(t^t>>14) / 4294967296
	}
	n := func(max int) int { return int(next() * float64(max)) }
	out := make([]byte, d.Length)
	words := []string{"apple", "banana", "kcal", " ", `{"id":`, "},\n", "Müesli", "0", "1", ";"}
	switch d.Kind {
	case "random":
		for i := range out {
			out[i] = byte(n(256))
		}
	case "skewed":
		for i := range out {
			out[i] = byte(math.Floor(math.Pow(next(), 12) * 256))
		}
	case "few":
		for i := range out {
			out[i] = byte(97 + n(3))
		}
	case "runs", "repeat", "text":
		for i := 0; i < d.Length; {
			if d.Kind == "runs" {
				value := byte(n(256))
				for k := n(600); k > 0 && i < d.Length; k-- {
					out[i] = value
					i++
				}
			} else if d.Kind == "repeat" && i > 40 && next() < 0.6 {
				back := 1 + n(min(i, 40000))
				for k := 3 + n(300); k > 0 && i < d.Length; k-- {
					out[i] = out[i-back]
					i++
				}
			} else {
				i += copy(out[i:], words[n(len(words))])
			}
		}
	}
	return out
}

func hash(b []byte) string { return fmt.Sprintf("%d %x", len(b), sha256.Sum256(b)) }

type sink struct{ bytes.Buffer }

func (*sink) Flush() error { return nil }

func TestVectors(t *testing.T) {
	local := time.Local
	time.Local = time.UTC
	now = func() time.Time { return time.Date(2031, 7, 9, 13, 47, 33, 0, time.UTC) }
	defer func() { time.Local, now = local, time.Now }()

	vectors.Replay(t, "build", func(args vectors.Args) (any, error) {
		var ops []struct {
			Add    *string
			Stored bool
			Write  *int
			Data   data
			Close  int
		}
		args.Into(&ops)
		archive, err := Build(func(add Add) error {
			var entries []*Entry
			for _, op := range ops {
				switch {
				case op.Add != nil:
					e, err := add(*op.Add, op.Stored)
					if err != nil {
						return err
					}
					entries = append(entries, e)
				case op.Write != nil:
					if _, err := entries[*op.Write].Write(op.Data.bytes()); err != nil {
						return err
					}
				default:
					if err := entries[op.Close].Close(); err != nil {
						return err
					}
				}
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
		var out sink
		if err := archive.Stream(context.Background(), &out); err != nil {
			return nil, err
		}
		return hash(out.Bytes()), nil
	})

	vectors.Replay(t, "pack", func(args vectors.Args) (any, error) {
		var specs []struct {
			Name   string
			Data   data
			Stored bool
		}
		args.Into(&specs)
		files := make([]File, len(specs))
		for i, s := range specs {
			files[i] = File{Name: s.Name, Data: s.Data.bytes(), Stored: s.Stored}
		}
		out, err := Pack(files)
		if err != nil {
			return nil, err
		}
		return hash(out), nil
	})
}

func TestOpenEntry(t *testing.T) {
	_, err := Build(func(add Add) error {
		e, err := add("a", false)
		if err != nil {
			return err
		}
		if err := e.Close(); err != nil {
			return err
		}
		if _, err := e.WriteString("x"); err == nil {
			t.Error("wrote to a closed entry")
		}
		_, err = add("b", false)
		return err
	})
	if err == nil {
		t.Error("finished with an entry open")
	}
}

func TestUnzipVectors(t *testing.T) {
	vectors.Replay(t, "unzip", func(args vectors.Args) (any, error) {
		var archive []byte
		args.Into(&archive)
		seen := []any{}
		files, err := Unzip(archive, func(m Member) (bool, error) {
			seen = append(seen, []any{m.Name, float64(m.Size), float64(m.OriginalSize)})
			if len(seen) > 50 {
				return false, errors.New("too many")
			}
			return m.OriginalSize <= 1<<20, nil
		})
		if err != nil {
			return nil, err
		}
		out := []any{}
		for _, f := range files {
			sum := sha256.Sum256(f.Data)
			out = append(out, []any{f.Name, float64(len(f.Data)), hex.EncodeToString(sum[:])})
		}
		return js.NewObject("seen", seen, "files", out), nil
	})
}

func TestWaitingEntriesHoldOnlyWhatWasCompressed(t *testing.T) {
	a, err := Build(func(add Add) error {
		first, err := add("a", false)
		if err != nil {
			return err
		}
		second, err := add("b", false)
		if err != nil {
			return err
		}
		row := bytes.Repeat([]byte("x"), 9000)
		for range 200 {
			if _, err := second.Write(row); err != nil {
				return err
			}
		}
		held, used := 0, 0
		for _, p := range second.waiting {
			held, used = held+cap(p), used+len(p)
		}
		if held > 2*used+1024 {
			t.Errorf("%d bytes held for %d compressed", held, used)
		}
		if err := second.Close(); err != nil {
			return err
		}
		return first.Close()
	})
	if err != nil {
		t.Fatal(err)
	}
	a.Close()
}
