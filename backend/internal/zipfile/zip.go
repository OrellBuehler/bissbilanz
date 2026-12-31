// Package zipfile writes zip archives byte for byte as the fflate library
// does: Build is the streamed archive of $lib/server/zip-file.ts, Pack the one
// built in memory.
package zipfile

import (
	"encoding/binary"
	"errors"
	"hash/crc32"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const max32 = 0xFFFFFFFF

var (
	le  = binary.LittleEndian
	now = clock.Now
)

type header struct {
	name       []byte
	unicode    bool
	flag       byte
	method     uint16
	crc        uint32
	size       int64
	compressed int64
}

func newHeader(name string) (header, error) {
	h := header{name: []byte(name), method: 8}
	h.unicode = len(h.name) != js.Len(name)
	if len(h.name) > 65535 {
		return h, errors.New("filename too long")
	}
	return h, nil
}

func dosTime() (uint32, error) {
	t := now().In(time.Local)
	y := t.Year() - 1980
	if y < 0 || y > 119 {
		return 0, errors.New("date not in range 1980-2099")
	}
	return uint32(y)<<25 | uint32(t.Month())<<21 | uint32(t.Day())<<16 |
		uint32(t.Hour())<<11 | uint32(t.Minute())<<5 | uint32(t.Second())>>1, nil
}

// write appends a local header, or the central one when offset is not
// negative. With streamed the sizes follow the data, in a descriptor.
func (h *header) write(out []byte, streamed bool, offset int64) ([]byte, error) {
	central := offset >= 0
	at, err := dosTime()
	if err != nil {
		return nil, err
	}
	if central {
		out = le.AppendUint32(out, 0x2014B50)
		out = append(out, 20, 0)
	} else {
		out = le.AppendUint32(out, 0x4034B50)
	}
	flag := h.flag << 1
	if streamed && !central {
		flag |= 8
	}
	var unicode byte
	if h.unicode {
		unicode = 8
	}
	out = append(out, 20, 0, flag, unicode)
	out = le.AppendUint16(out, h.method)
	out = le.AppendUint32(out, at)

	var extra []byte
	size, compressed := h.size, h.compressed
	if streamed && !central {
		out = append(out, make([]byte, 12)...)
	} else {
		if max(size, compressed, offset) > max32 {
			body := le.AppendUint64(nil, uint64(size))
			body = le.AppendUint64(body, uint64(compressed))
			if central {
				body = le.AppendUint64(body, uint64(offset))
				offset = max32
			}
			extra = le.AppendUint16([]byte{1, 0}, uint16(len(body)))
			extra = append(extra, body...)
			size, compressed = max32, max32
		}
		out = le.AppendUint32(out, h.crc)
		out = le.AppendUint32(out, uint32(compressed))
		out = le.AppendUint32(out, uint32(size))
	}
	out = le.AppendUint16(out, uint16(len(h.name)))
	out = le.AppendUint16(out, uint16(len(extra)))
	if central {
		out = append(out, make([]byte, 10)...)
		out = le.AppendUint32(out, uint32(offset))
	}
	out = append(out, h.name...)
	return append(out, extra...), nil
}

// end appends the central directory; at is where it starts in the archive.
func end(out []byte, at int64, headers []*header, streamed bool, offsets []int64) ([]byte, error) {
	start := len(out)
	var err error
	for i, h := range headers {
		if out, err = h.write(out, streamed, offsets[i]); err != nil {
			return nil, err
		}
	}
	count, length, offset := len(headers), int64(len(out)-start), at
	if count > 65535 || offset > max32 {
		record := uint64(offset + length)
		out = le.AppendUint32(out, 0x6064B50)
		out = le.AppendUint64(out, 44)
		out = append(out, 45, 0, 45, 0, 0, 0, 0, 0, 0, 0, 0, 0)
		out = le.AppendUint64(out, uint64(count))
		out = le.AppendUint64(out, uint64(count))
		out = le.AppendUint64(out, uint64(length))
		out = le.AppendUint64(out, uint64(offset))
		out = le.AppendUint32(out, 0x7064B50)
		out = le.AppendUint32(out, 0)
		out = le.AppendUint64(out, record)
		out = le.AppendUint32(out, 1)
		count, length, offset = 65535, max32, max32
	}
	out = le.AppendUint32(out, 0x6054B50)
	out = le.AppendUint32(out, 0)
	out = le.AppendUint16(out, uint16(count))
	out = le.AppendUint16(out, uint16(count))
	out = le.AppendUint32(out, uint32(length))
	out = le.AppendUint32(out, uint32(offset))
	return le.AppendUint16(out, 0), nil
}

// File is one entry of Pack. Stored skips the compression.
type File struct {
	Name   string
	Data   []byte
	Stored bool
}

// compressed at once, in another thread, by fflate from this size on.
const largeBytes = 160000

// Pack is zip(files, { level: 6 }) with level 0 for the stored ones. The data
// of the files lies in the order fflate finishes them in: the stored ones, the
// small ones, the large ones; the directory keeps the order given.
func Pack(files []File) ([]byte, error) {
	size := 0
	for _, f := range files {
		if f.Stored {
			size += len(f.Data)
		} else {
			size += len(f.Data) / 4
		}
		size += 2 * (64 + len(f.Name))
	}
	out := make([]byte, 0, size)
	headers := make([]*header, len(files))
	offsets := make([]int64, len(files))
	rank := func(f File) int {
		switch {
		case f.Stored:
			return 0
		case len(f.Data) < largeBytes:
			return 1
		}
		return 2
	}
	for r := range 3 {
		for i, f := range files {
			if rank(f) != r {
				continue
			}
			h, err := newHeader(f.Name)
			if err != nil {
				return nil, err
			}
			data := f.Data
			if f.Stored {
				h.method = 0
			} else {
				data = deflate(f.Data, 6)
			}
			h.crc = crc32.ChecksumIEEE(f.Data)
			h.size, h.compressed = int64(len(f.Data)), int64(len(data))
			offsets[i] = int64(len(out))
			if out, err = h.write(out, false, -1); err != nil {
				return nil, err
			}
			out = append(out, data...)
			headers[i] = &h
		}
	}
	return end(out, int64(len(out)), headers, false, offsets)
}
