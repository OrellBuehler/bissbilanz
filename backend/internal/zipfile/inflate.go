package zipfile

import "errors"

// Inflating as fflate's inflateSync does into a buffer of the declared size:
// what does not fit is dropped, what is not there reads as zero, and only what
// fflate notices is an error. The data of an upload is somebody else's, so
// compress/flate, which refuses other things, would not do.

var (
	errEOF           = errors.New("unexpected EOF")
	errBlockType     = errors.New("invalid block type")
	errLength        = errors.New("invalid length/literal")
	errDistance      = errors.New("invalid distance")
	clim             = [19]int{16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15}
	fleb             = [32]int{0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5}
	fdeb             = [32]int{0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13}
	fl, fd           = baseTable(&fleb, 2), baseTable(&fdeb, 0)
	inflateReversed  = reversedBits()
	inflateLengths   = inflateLengthMap()
	inflateDistances = inflateDistanceMap()
)

// baseTable is freb; the start of fdeb wraps around in u16 and so does this.
func baseTable(extra *[32]int, start int) [31]int {
	var out [31]int
	for i := range 31 {
		shift := 0
		if i > 0 {
			shift = extra[i-1]
		}
		start += 1 << shift
		out[i] = int(uint16(start))
	}
	if extra == &fleb {
		out[28] = 258
	}
	return out
}

func reversedBits() *[32768]uint16 {
	var out [32768]uint16
	for i := range out {
		x := (i&0xAAAA)>>1 | (i&0x5555)<<1
		x = (x&0xCCCC)>>2 | (x&0x3333)<<2
		x = (x&0xF0F0)>>4 | (x&0x0F0F)<<4
		out[i] = uint16(((x&0xFF00)>>8 | (x&0x00FF)<<8) >> 1)
	}
	return &out
}

func inflateLengthMap() []uint16 {
	lengths := make([]uint8, 288)
	for i := range lengths {
		switch {
		case i < 144:
			lengths[i] = 8
		case i < 256:
			lengths[i] = 9
		case i < 280:
			lengths[i] = 7
		default:
			lengths[i] = 8
		}
	}
	return huffman(lengths, 9)
}

func inflateDistanceMap() []uint16 {
	lengths := make([]uint8, 32)
	for i := range lengths {
		lengths[i] = 5
	}
	return huffman(lengths, 5)
}

// huffman is hMap with r set: symbol and code length by the next bits.
func huffman(lengths []uint8, maxBits int) []uint16 {
	counts := make([]uint16, maxBits)
	for _, n := range lengths {
		if n > 0 {
			counts[n-1]++
		}
	}
	next := make([]uint16, maxBits)
	for i := 1; i < maxBits; i++ {
		next[i] = uint16((int(next[i-1]) + int(counts[i-1])) << 1)
	}
	out := make([]uint16, 1<<maxBits)
	drop := 15 - maxBits
	for symbol, n := range lengths {
		if n == 0 {
			continue
		}
		entry := uint16(symbol<<4 | int(n))
		free := maxBits - int(n)
		v := int(next[n-1]) << free
		next[n-1]++
		for last := v | (1<<free - 1); v <= last; v++ {
			at := 0
			if v < len(inflateReversed) {
				at = int(inflateReversed[v]) >> drop
			}
			out[at] = entry
		}
	}
	return out
}

func longest(lengths []uint8) int {
	m := 0
	for _, n := range lengths {
		m = max(m, int(n))
	}
	return m
}

type bitReader []byte

func (d bitReader) at(i int) int {
	if i < 0 || i >= len(d) {
		return 0
	}
	return int(d[i])
}

func (d bitReader) bits(pos, mask int) int {
	o := pos / 8
	return ((d.at(o) | d.at(o+1)<<8) >> (pos & 7)) & mask
}

func (d bitReader) word(pos int) int {
	o := pos / 8
	return (d.at(o) | d.at(o+1)<<8 | d.at(o+2)<<16) >> (pos & 7)
}

// inflate fills out from raw DEFLATE data and returns how much of it was written.
func inflate(data []byte, out []byte) (int, error) {
	if len(data) == 0 {
		return 0, nil
	}
	dat := bitReader(data)
	total := len(data) * 8
	pos, n, final := 0, 0, 0
	put := func(b byte) {
		if n < len(out) {
			out[n] = b
		}
		n++
	}
	for {
		var lengths, distances []uint16
		var lengthBits, distanceBits int
		final = dat.bits(pos, 1)
		kind := dat.bits(pos+1, 3)
		pos += 3
		switch kind {
		case 0:
			start := (pos+7)/8 + 4
			length := dat.at(start-4) | dat.at(start-3)<<8
			end := start + length
			if end > len(data) {
				return 0, errEOF
			}
			if n < len(out) {
				copy(out[n:], data[start:end])
			}
			n += length
			pos = end * 8
		case 1:
			lengths, distances, lengthBits, distanceBits = inflateLengths, inflateDistances, 9, 5
		case 2:
			literals, codes := dat.bits(pos, 31)+257, dat.bits(pos+10, 15)+4
			count := literals + dat.bits(pos+5, 31) + 1
			pos += 14
			table := make([]uint8, count)
			var codeLengths [19]uint8
			for i := range codes {
				codeLengths[clim[i]] = uint8(dat.bits(pos+i*3, 7))
			}
			pos += codes * 3
			codeBits := longest(codeLengths[:])
			codeMap := huffman(codeLengths[:], codeBits)
			i := 0
			set := func(v uint8) {
				if i < len(table) {
					table[i] = v
				}
				i++
			}
			for i < count {
				r := int(codeMap[dat.bits(pos, 1<<codeBits-1)])
				pos += r & 15
				s := r >> 4
				if s < 16 {
					set(uint8(s))
					continue
				}
				var value uint8
				repeat := 0
				switch s {
				case 16:
					repeat = 3 + dat.bits(pos, 3)
					pos += 2
					if i > 0 && i <= len(table) {
						value = table[i-1]
					}
				case 17:
					repeat = 3 + dat.bits(pos, 7)
					pos += 3
				case 18:
					repeat = 11 + dat.bits(pos, 127)
					pos += 7
				}
				for range repeat {
					set(value)
				}
			}
			literal, distance := table[:literals], table[literals:]
			lengthBits, distanceBits = longest(literal), longest(distance)
			lengths, distances = huffman(literal, lengthBits), huffman(distance, distanceBits)
		default:
			return 0, errBlockType
		}
		if kind != 0 {
			if pos > total {
				return 0, errEOF
			}
			lengthMask, distanceMask := 1<<lengthBits-1, 1<<distanceBits-1
			for {
				code := int(lengths[dat.word(pos)&lengthMask])
				symbol := code >> 4
				pos += code & 15
				if pos > total {
					return 0, errEOF
				}
				if code == 0 {
					return 0, errLength
				}
				if symbol < 256 {
					put(byte(symbol))
					continue
				}
				if symbol == 256 {
					break
				}
				length := symbol - 254
				if symbol > 264 {
					i := symbol - 257
					length = dat.bits(pos, 1<<fleb[i]-1) + fl[i]
					pos += fleb[i]
				}
				d := int(distances[dat.word(pos)&distanceMask])
				dsym := d >> 4
				if d == 0 {
					return 0, errDistance
				}
				pos += d & 15
				// The last distance code has no base: what it copies is zeros.
				distance := -1
				if dsym < len(fd) {
					distance = fd[dsym]
					if dsym > 3 {
						distance += dat.word(pos) & (1<<fdeb[dsym] - 1)
						pos += fdeb[dsym]
					}
				}
				if pos > total {
					return 0, errEOF
				}
				end := n + length
				if distance >= 0 && n < distance {
					return 0, errDistance
				}
				for n < end && n < len(out) {
					if distance < 0 || n-distance >= len(out) {
						out[n] = 0
					} else {
						out[n] = out[n-distance]
					}
					n++
				}
				n = max(n, end)
			}
		}
		if final != 0 || n >= len(out) {
			break
		}
	}
	return min(n, len(out)), nil
}
