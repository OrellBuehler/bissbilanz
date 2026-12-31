package claude

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// lineDecoder is the SDK's LineDecoder, quirks included.
type lineDecoder struct {
	buffer []byte
	// carriage is the position after a \r that awaits its \n, or -1.
	carriage int
}

func newLineDecoder() *lineDecoder { return &lineDecoder{carriage: -1} }

// newline finds the next \n or \r from start: the position before and after it.
func newline(buffer []byte, start int) (preceding, index int, carriage, ok bool) {
	for i := max(start, 0); i < len(buffer); i++ {
		if buffer[i] == '\n' || buffer[i] == '\r' {
			return i, i + 1, buffer[i] == '\r', true
		}
	}
	return 0, 0, false, false
}

// head is subarray(0, end), where a negative end counts from the back.
func head(b []byte, end int) []byte {
	if end < 0 {
		end = max(len(b)+end, 0)
	}
	return b[:min(end, len(b))]
}

func (d *lineDecoder) decode(chunk []byte) []string {
	d.buffer = append(d.buffer[:len(d.buffer):len(d.buffer)], chunk...)
	var lines []string
	for {
		preceding, index, carriage, ok := newline(d.buffer, d.carriage)
		if !ok {
			return lines
		}
		if carriage && d.carriage < 0 {
			d.carriage = index
			continue
		}
		if d.carriage >= 0 && (index != d.carriage+1 || carriage) {
			lines = append(lines, js.DecodeText(head(d.buffer, d.carriage-1)))
			d.buffer = d.buffer[min(d.carriage, len(d.buffer)):]
			d.carriage = -1
			continue
		}
		end := preceding
		if d.carriage >= 0 {
			end--
		}
		lines = append(lines, js.DecodeText(head(d.buffer, end)))
		d.buffer = d.buffer[index:]
		d.carriage = -1
	}
}

func (d *lineDecoder) flush() []string {
	if len(d.buffer) == 0 {
		return nil
	}
	return d.decode([]byte("\n"))
}

type serverSentEvent struct {
	event *string
	data  string
}

type sseDecoder struct {
	event *string
	data  []string
}

func (d *sseDecoder) decode(line string) *serverSentEvent {
	line = strings.TrimSuffix(line, "\r")
	if line == "" {
		if (d.event == nil || *d.event == "") && len(d.data) == 0 {
			return nil
		}
		sse := &serverSentEvent{d.event, strings.Join(d.data, "\n")}
		d.event, d.data = nil, nil
		return sse
	}
	if strings.HasPrefix(line, ":") {
		return nil
	}
	field, value, _ := strings.Cut(line, ":")
	value = strings.TrimPrefix(value, " ")
	switch field {
	case "event":
		d.event = &value
	case "data":
		d.data = append(d.data, value)
	}
	return nil
}
