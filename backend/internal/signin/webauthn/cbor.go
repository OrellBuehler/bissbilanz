// Package webauthn checks passkey ceremonies the way @simplewebauthn/server does.
package webauthn

import (
	"encoding/binary"
	"errors"
	"math"
	"unicode/utf16"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The CBOR values are the ones @levischuck/tiny-cbor gives: numbers are float64,
// integers beyond 2^53 a bigInteger, maps keep their order.
type (
	cborMap struct {
		keys   []any
		values []any
	}
	cborTag struct {
		tag, value any
	}
	undefined  struct{}
	bigInteger struct {
		negative bool
		argument uint64
	}
)

const (
	maxSafeInteger = 1<<53 - 1
	maxCBORDepth   = 4000
)

var errCBOR = errors.New("unsupported or not well formed CBOR")

func (m *cborMap) get(key any) any {
	if m == nil {
		return undefined{}
	}
	for i, k := range m.keys {
		if k == key {
			return m.values[i]
		}
	}
	return undefined{}
}

type cborReader struct {
	data  []byte
	depth int
}

// length reads an argument and returns it with the number of bytes it took,
// first byte included. Beyond [24, 2^53) an eight byte argument stays big.
func (r *cborReader) length(argument byte, index int) (uint64, bool, int, error) {
	if argument < 24 {
		return uint64(argument), false, 1, nil
	}
	rest := r.data[index+1:]
	var out uint64
	size := 0
	switch argument {
	case 24:
		if len(rest) > 0 {
			out, size = uint64(rest[0]), 2
		}
	case 25:
		if len(rest) > 1 {
			out, size = uint64(binary.BigEndian.Uint16(rest)), 3
		}
	case 26:
		if len(rest) > 3 {
			out, size = uint64(binary.BigEndian.Uint32(rest)), 5
		}
	case 27:
		if len(rest) > 7 {
			out = binary.BigEndian.Uint64(rest)
			return out, out < 24 || out > maxSafeInteger, 9, nil
		}
	}
	if out < 24 {
		return 0, false, 0, errCBOR
	}
	return out, false, size, nil
}

func (r *cborReader) bytes(argument byte, index int) ([]byte, int, error) {
	length, big, consumed, err := r.length(argument, index)
	if err != nil {
		return nil, 0, err
	}
	start := index + consumed
	if big || length > uint64(len(r.data)-start) {
		return nil, 0, errCBOR
	}
	return append([]byte{}, r.data[start:start+int(length)]...), consumed + int(length), nil
}

func (r *cborReader) next(index int) (any, int, error) {
	if index >= len(r.data) {
		return nil, 0, errCBOR
	}
	if r.depth++; r.depth > maxCBORDepth {
		return nil, 0, errCBOR
	}
	defer func() { r.depth-- }()
	first := r.data[index]
	major, argument := first>>5, first&0x1f
	switch major {
	case 0, 1:
		value, big, consumed, err := r.length(argument, index)
		if err != nil {
			return nil, 0, err
		}
		if big {
			return bigInteger{major == 1, value}, consumed, nil
		}
		if major == 1 {
			return -float64(value) - 1, consumed, nil
		}
		return float64(value), consumed, nil
	case 2:
		value, consumed, err := r.bytes(argument, index)
		return value, consumed, err
	case 3:
		value, consumed, err := r.bytes(argument, index)
		if err != nil {
			return nil, 0, err
		}
		return js.DecodeText(value), consumed, nil
	case 4, 5:
		if argument == 0 {
			if major == 4 {
				return []any{}, 1, nil
			}
			return &cborMap{}, 1, nil
		}
		count, _, consumed, err := r.length(argument, index)
		if err != nil {
			return nil, 0, err
		}
		list, m := []any{}, &cborMap{}
		seen := map[any]bool{}
		for i := uint64(0); i < count; i++ {
			if len(r.data)-index-consumed <= 0 {
				return nil, 0, errCBOR
			}
			key, n, err := r.next(index + consumed)
			if err != nil {
				return nil, 0, err
			}
			consumed += n
			if major == 4 {
				list = append(list, key)
				continue
			}
			if len(r.data)-index-consumed <= 0 {
				return nil, 0, errCBOR
			}
			switch k := key.(type) {
			case string:
			case float64:
				if math.IsNaN(k) {
					key = "\x00NaN"
				}
			default:
				return nil, 0, errCBOR
			}
			if seen[key] {
				return nil, 0, errCBOR
			}
			seen[key] = true
			value, n, err := r.next(index + consumed)
			if err != nil {
				return nil, 0, err
			}
			consumed += n
			m.keys, m.values = append(m.keys, key), append(m.values, value)
		}
		if major == 4 {
			return list, consumed, nil
		}
		return m, consumed, nil
	case 6:
		tag, big, consumed, err := r.length(argument, index)
		if err != nil {
			return nil, 0, err
		}
		value, n, err := r.next(index + consumed)
		if err != nil {
			return nil, 0, err
		}
		if big {
			return cborTag{bigInteger{argument: tag}, value}, consumed + n, nil
		}
		return cborTag{float64(tag), value}, consumed + n, nil
	}
	switch argument {
	case 20:
		return false, 1, nil
	case 21:
		return true, 1, nil
	case 22:
		return nil, 1, nil
	case 23:
		return undefined{}, 1, nil
	case 25:
		if index+3 <= len(r.data) {
			switch binary.BigEndian.Uint16(r.data[index+1:]) {
			case 0x7c00:
				return math.Inf(1), 3, nil
			case 0x7e00:
				return math.NaN(), 3, nil
			case 0xfc00:
				return math.Inf(-1), 3, nil
			}
		}
	case 26:
		if index+5 <= len(r.data) {
			return float64(math.Float32frombits(binary.BigEndian.Uint32(r.data[index+1:]))), 5, nil
		}
	case 27:
		if index+9 <= len(r.data) {
			return math.Float64frombits(binary.BigEndian.Uint64(r.data[index+1:])), 9, nil
		}
	}
	return nil, 0, errCBOR
}

// decodeFirst reads one value and ignores what follows it.
func decodeFirst(data []byte) (any, error) {
	value, _, err := (&cborReader{data: data}).next(0)
	return value, err
}

func decodeMap(data []byte) (*cborMap, error) {
	value, err := decodeFirst(data)
	if err != nil {
		return nil, err
	}
	m, ok := value.(*cborMap)
	if !ok {
		return nil, errors.New("CBOR value is not a map")
	}
	return m, nil
}

func appendHead(out []byte, major byte, argument uint64) []byte {
	major <<= 5
	switch {
	case argument < 24:
		return append(out, major|byte(argument))
	case argument <= math.MaxUint8:
		return append(out, major|24, byte(argument))
	case argument <= math.MaxUint16:
		return binary.BigEndian.AppendUint16(append(out, major|25), uint16(argument))
	case argument <= math.MaxUint32:
		return binary.BigEndian.AppendUint32(append(out, major|26), uint32(argument))
	}
	return binary.BigEndian.AppendUint64(append(out, major|27), argument)
}

// encode writes a decoded value as tiny-cbor does: a text string is announced
// with its length in UTF-16 units.
func encode(out []byte, value any) []byte {
	switch v := value.(type) {
	case bool:
		if v {
			return append(out, 0xf5)
		}
		return append(out, 0xf4)
	case nil:
		return append(out, 0xf6)
	case undefined:
		return append(out, 0xf7)
	case float64:
		if v == math.Trunc(v) && math.Abs(v) <= maxSafeInteger {
			if v < 0 {
				return appendHead(out, 1, uint64(-v))
			}
			return appendHead(out, 0, uint64(v))
		}
		if math.IsNaN(v) || math.IsInf(v, 0) || float64(float32(v)) == v {
			return binary.BigEndian.AppendUint32(append(out, 0xfa), math.Float32bits(float32(v)))
		}
		return binary.BigEndian.AppendUint64(append(out, 0xfb), math.Float64bits(v))
	case bigInteger:
		if v.negative {
			// The negated value is encoded without the offset of one.
			return appendHead(out, 1, v.argument+1)
		}
		return appendHead(out, 0, v.argument)
	case string:
		units := 0
		for _, r := range v {
			units += utf16.RuneLen(r)
		}
		return append(appendHead(out, 3, uint64(units)), v...)
	case []byte:
		return append(appendHead(out, 2, uint64(len(v))), v...)
	case []any:
		out = appendHead(out, 4, uint64(len(v)))
		for _, item := range v {
			out = encode(out, item)
		}
		return out
	case *cborMap:
		out = appendHead(out, 5, uint64(len(v.keys)))
		for i, key := range v.keys {
			if key == "\x00NaN" {
				key = math.NaN()
			}
			out = encode(encode(out, key), v.values[i])
		}
		return out
	case cborTag:
		tag, ok := v.tag.(float64)
		if !ok {
			return encode(appendHead(out, 6, v.tag.(bigInteger).argument), v.value)
		}
		return encode(appendHead(out, 6, uint64(tag)), v.value)
	}
	return out
}
