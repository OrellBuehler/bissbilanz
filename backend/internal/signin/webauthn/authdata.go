package webauthn

import (
	"bytes"
	"encoding/binary"
	"errors"
)

type flags struct{ up, uv, be, bs, at, ed bool }

type authData struct {
	rpIDHash     []byte
	flags        flags
	counter      uint32
	aaguid       []byte
	credentialID []byte
	publicKey    []byte
}

var errAuthData = errors.New("authenticator data is not well formed")

// slice clamps to the data, as Uint8Array.slice does.
func slice(data []byte, from, to int) []byte {
	from, to = min(from, len(data)), min(to, len(data))
	return data[from:max(from, to)]
}

var badEdDSAKey = []byte{0xa3, 0x01, 0x63, 'O', 'K', 'P', 0x03, 0x27, 0x20, 0x67, 'E', 'd', '2', '5', '5', '1', '9'}

func parseAuthData(data []byte) (*authData, error) {
	if len(data) < 37 {
		return nil, errAuthData
	}
	f := data[32]
	out := &authData{
		rpIDHash: data[:32],
		flags:    flags{f&1 != 0, f&4 != 0, f&8 != 0, f&16 != 0, f&64 != 0, f&128 != 0},
		counter:  binary.BigEndian.Uint32(data[33:]),
	}
	pointer := 37
	if out.flags.at {
		out.aaguid = slice(data, pointer, pointer+16)
		pointer += 16
		if pointer+2 > len(data) {
			return nil, errAuthData
		}
		length := int(binary.BigEndian.Uint16(data[pointer:]))
		pointer += 2
		out.credentialID = slice(data, pointer, pointer+length)
		pointer += length
		rest := append([]byte{}, slice(data, pointer, len(data))...)
		if bytes.HasPrefix(rest, badEdDSAKey) {
			rest[0] = 0xa4
		}
		key, err := decodeFirst(rest)
		if err != nil {
			return nil, err
		}
		out.publicKey = encode(nil, key)
		pointer += len(out.publicKey)
	}
	if out.flags.ed {
		extensions, err := decodeFirst(slice(data, pointer, len(data)))
		if err != nil {
			return nil, err
		}
		encoded := encode(nil, extensions)
		again, err := decodeFirst(encoded)
		if err != nil || !convertibleExtensions(again) {
			return nil, errAuthData
		}
		pointer += len(encoded)
	}
	if len(data) > pointer {
		return nil, errAuthData
	}
	return out, nil
}

// convertibleExtensions says whether the extensions can be turned into an
// object, which takes something that iterates over pairs.
func convertibleExtensions(value any) bool {
	switch v := value.(type) {
	case *cborMap:
		for _, item := range v.values {
			if m, ok := item.(*cborMap); ok && !convertibleExtensions(m) {
				return false
			}
		}
		return true
	case string:
		return true
	case []byte:
		return len(v) == 0
	case []any:
		for _, item := range v {
			switch item.(type) {
			case []any, string, []byte:
			case *cborMap:
			default:
				return false
			}
		}
		return true
	}
	return false
}
