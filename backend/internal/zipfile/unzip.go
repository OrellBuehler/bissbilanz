package zipfile

import (
	"errors"
	"fmt"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var errZipData = errors.New("invalid zip data")

// Member is what the directory says of an entry. Both sizes are whatever the
// maker of the archive wrote.
type Member struct {
	Name               string
	Size, OriginalSize int64
}

// Extracted is an unpacked entry.
type Extracted struct {
	Name string
	Data []byte
}

type archiveBytes []byte

func (d archiveBytes) at(i int64) uint64 {
	if i < 0 || i >= int64(len(d)) {
		return 0
	}
	return uint64(d[i])
}

func (d archiveBytes) u16(i int64) int64 { return int64(d.at(i) | d.at(i+1)<<8) }

func (d archiveBytes) u32(i int64) int64 {
	return int64(d.at(i) | d.at(i+1)<<8 | d.at(i+2)<<16 | d.at(i+3)<<24)
}

// far is beyond any archive and still safe to add to.
const far = 1 << 56

func (d archiveBytes) u64(i int64) int64 {
	low, high := d.u32(i), d.u32(i+4)
	if high >= far>>32 {
		return far
	}
	return low + high<<32
}

func (d archiveBytes) slice(from, to int64) []byte {
	n := int64(len(d))
	from = min(max(from, 0), n)
	to = min(max(to, from), n)
	return d[from:to]
}

func latin1(b []byte) string {
	out := make([]rune, len(b))
	for i, c := range b {
		out[i] = rune(c)
	}
	return string(out)
}

// Unzip is fflate's unzipSync: the entries filter accepts, as the keys of an
// object in which a later entry of the same name replaces an earlier one. An
// error of filter is returned as it is; every other error means the archive is
// damaged. What was stored without compression is a part of data, not a copy.
func Unzip(data []byte, filter func(Member) (bool, error)) ([]Extracted, error) {
	d := archiveBytes(data)
	length := int64(len(d))
	e := length - 22
	for ; d.u32(e) != 0x6054B50; e-- {
		if e < 0 || length-e > 65558 {
			return nil, errZipData
		}
	}
	count := d.u16(e + 8)
	offset := d.u32(e + 16)
	if d.u32(e-20) == 0x7064B50 {
		record := d.u64(e - 12)
		if d.u32(record) == 0x6064B50 {
			count = d.u32(record + 32)
			offset = d.u64(record + 48)
		}
	}
	files := js.NewObject()
	for range count {
		nameLength, extraLength := d.u16(offset+28), d.u16(offset+30)
		raw := d.slice(offset+46, offset+46+nameLength)
		name := latin1(raw)
		if d.u16(offset+8)&2048 != 0 {
			name = js.DecodeText(raw)
		}
		extra := offset + 46 + nameLength
		method := d.u16(offset + 10)
		size, original, local := d.u32(offset+20), d.u32(offset+24), d.u32(offset+42)
		wideSize, wideOriginal, wideLocal := size == max32, original == max32, local == max32
		if wideSize || wideOriginal || wideLocal {
			for b := extra; b+4 < extra+extraLength; b += 4 + d.u16(b+2) {
				if d.u16(b) != 1 {
					continue
				}
				after := func(flags ...bool) int64 {
					at := b + 4
					for _, set := range flags {
						if set {
							at += 8
						}
					}
					return at
				}
				if wideSize {
					size = d.u64(after(wideOriginal))
				}
				if wideLocal {
					local = d.u64(after(wideOriginal, wideSize))
				}
				if wideOriginal {
					original = d.u64(after())
				}
				break
			}
		}
		start := local + 30 + d.u16(local+26) + d.u16(local+28)
		offset = extra + extraLength + d.u16(offset+32)
		if offset > length || start+size > length || (method == 8 && original > size*1032) {
			return nil, errZipData
		}
		take, err := filter(Member{Name: name, Size: size, OriginalSize: original})
		if err != nil {
			return nil, err
		}
		if !take {
			continue
		}
		switch method {
		case 0:
			files.Set(name, slices.Clip(d.slice(start, start+size)))
		case 8:
			out := make([]byte, original)
			n, err := inflate(d.slice(start, start+size), out)
			if err != nil {
				return nil, err
			}
			files.Set(name, out[:n])
		default:
			return nil, fmt.Errorf("unknown compression type %d", method)
		}
	}
	out := make([]Extracted, 0, files.Len())
	files.Each(func(name string, value any) {
		out = append(out, Extracted{Name: name, Data: value.([]byte)})
	})
	return out, nil
}
