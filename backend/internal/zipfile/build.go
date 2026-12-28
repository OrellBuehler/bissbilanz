package zipfile

import (
	"bytes"
	"context"
	"errors"
	"hash/crc32"
	"io"
	"os"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const (
	bufferBytes = 256 * 1024
	idle        = 5 * time.Minute
)

// Entry is a file of an archive that is being built.
type Entry struct {
	b       *builder
	h       header
	deflate *stream
	// waiting holds what was compressed while an earlier entry was open.
	waiting [][]byte
	length  int64
	closed  bool
}

type builder struct {
	file    *os.File
	size    int64
	entries []*Entry
	current int
	err     error
}

// Add opens an entry. Stored skips the compression, for content that is
// compressed already.
type Add func(name string, stored bool) (*Entry, error)

func (b *builder) emit(p []byte) {
	if b.err != nil {
		return
	}
	n, err := b.file.Write(p)
	b.size += int64(n)
	b.err = err
}

func (e *Entry) emit(p []byte) {
	e.length += int64(len(p))
	if e.b.entries[e.b.current] == e {
		e.b.emit(p)
	} else {
		// A block is a slice of an array as large as the data it was made
		// from; fflate keeps a copy.
		e.waiting = append(e.waiting, bytes.Clone(p))
	}
}

func (b *builder) add(name string, stored bool) (*Entry, error) {
	h, err := newHeader(name)
	if err != nil {
		return nil, err
	}
	// Level 0 rather than the zip method "stored": sizes follow the data here,
	// which some readers only accept for deflated entries.
	level := 6
	if stored {
		level, h.flag = 0, 2
	}
	local, err := h.write(nil, true, -1)
	if err != nil {
		return nil, err
	}
	e := &Entry{b: b, h: h, deflate: newStream(level)}
	b.entries = append(b.entries, e)
	e.emit(local)
	e.length = 0
	return e, b.err
}

func (e *Entry) push(p []byte, final bool) error {
	if e.closed {
		return errors.New("stream finished")
	}
	e.h.crc = crc32.Update(e.h.crc, crc32.IEEETable, p)
	e.h.size += int64(len(p))
	e.deflate.push(p, final, e.emit)
	return e.b.err
}

func (e *Entry) Write(p []byte) (int, error) {
	if err := e.push(p, false); err != nil {
		return 0, err
	}
	return len(p), nil
}

func (e *Entry) WriteString(s string) (int, error) { return e.Write([]byte(s)) }

func (e *Entry) Close() error {
	if err := e.push(nil, true); err != nil {
		return err
	}
	e.h.compressed = e.length
	e.closed, e.deflate = true, nil
	b := e.b
	for b.current < len(b.entries) && b.entries[b.current].closed {
		done := b.entries[b.current]
		descriptor := le.AppendUint32(nil, 0x8074B50)
		descriptor = le.AppendUint32(descriptor, done.h.crc)
		if max(done.h.compressed, done.h.size) > max32 {
			descriptor = le.AppendUint64(descriptor, uint64(done.h.compressed))
			descriptor = le.AppendUint64(descriptor, uint64(done.h.size))
		} else {
			descriptor = le.AppendUint32(descriptor, uint32(done.h.compressed))
			descriptor = le.AppendUint32(descriptor, uint32(done.h.size))
		}
		b.emit(descriptor)
		b.current++
		if b.current < len(b.entries) {
			for _, p := range b.entries[b.current].waiting {
				b.emit(p)
			}
			b.entries[b.current].waiting = nil
		}
	}
	return b.err
}

func (b *builder) finish() error {
	headers := make([]*header, len(b.entries))
	offsets := make([]int64, len(b.entries))
	var offset int64
	for i, e := range b.entries {
		if !e.closed {
			return errors.New("zip entry left open")
		}
		headers[i], offsets[i] = &e.h, offset
		descriptor := int64(16)
		if max(e.h.compressed, e.h.size) > max32 {
			descriptor = 24
		}
		offset += int64(30+len(e.h.name)) + e.h.compressed + descriptor
	}
	directory, err := end(nil, offset, headers, true, offsets)
	if err != nil {
		return err
	}
	b.emit(directory)
	return b.err
}

// Archive is a finished zip in a file that has no name any more: its space is
// free again when the archive is closed and also when the process dies.
type Archive struct {
	Size  int64
	file  *os.File
	stall *time.Timer
}

// Build makes a zip in a temporary file, so its size does not matter to the
// memory. Several entries can be open at once; what comes after the first open
// one waits in memory, compressed. The archive is closed once streamed, and
// after five minutes without a read.
func Build(build func(add Add) error) (*Archive, error) {
	file, err := os.CreateTemp("", "bissbilanz-*.zip")
	if err != nil {
		return nil, err
	}
	b := &builder{file: file}
	err = os.Remove(file.Name())
	if err == nil {
		err = build(b.add)
	}
	if err == nil {
		err = b.finish()
	}
	if err != nil {
		file.Close()
		return nil, err
	}
	a := &Archive{Size: b.size, file: file}
	a.stall = time.AfterFunc(idle, func() { file.Close() })
	return a, nil
}

func (a *Archive) Close() error {
	a.stall.Stop()
	return a.file.Close()
}

// Stream is the body of the response; it closes the archive.
func (a *Archive) Stream(ctx context.Context, w web.Flusher) error {
	defer a.Close()
	buf := make([]byte, bufferBytes)
	for position := int64(0); position < a.Size; {
		if err := ctx.Err(); err != nil {
			return err
		}
		if !a.stall.Reset(idle) {
			return errors.New("The download stalled")
		}
		n, err := a.file.ReadAt(buf[:min(bufferBytes, a.Size-position)], position)
		if n == 0 {
			if err == nil || errors.Is(err, io.EOF) {
				err = errors.New("The temporary file ended early")
			}
			return err
		}
		position += int64(n)
		if _, err := w.Write(buf[:n]); err != nil {
			return err
		}
		if err := w.Flush(); err != nil {
			return err
		}
	}
	return nil
}
