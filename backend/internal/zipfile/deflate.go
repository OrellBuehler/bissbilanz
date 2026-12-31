package zipfile

import (
	"bytes"
	"math"
	"slices"
)

// The compressor is the one of fflate 0.8, ported operation by operation:
// compress/flate finds other matches and cuts other blocks, so its archives
// would not be byte equal.

var (
	lengthExtra = [32]int{0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5}
	distExtra   = [32]int{0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13}
	codeOrder   = [19]int{16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15}

	lengthCode = reverseBase(lengthExtra, 2)
	distCode   = reverseBase(distExtra, 0)
	reversed   = reverseBits()

	fixedLengths, fixedDists = fixedTrees()
	fixedLengthMap           = huffmanMap(fixedLengths, 9)
	fixedDistMap             = huffmanMap(fixedDists, 5)

	// nice<<13 | chain, by level
	levels = [9]int{65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632}
)

func reverseBase(extra [32]int, start int) []int {
	var base [31]int
	for i := range base {
		previous := 0
		if i > 0 {
			previous = extra[i-1]
		}
		start += 1 << previous
		base[i] = start
	}
	codes := make([]int, base[30])
	for i := 1; i < 30; i++ {
		for j := base[i]; j < base[i+1]; j++ {
			codes[j] = (j-base[i])<<5 | i
		}
	}
	if extra == lengthExtra {
		codes[258] = 28
	}
	return codes
}

func reverseBits() []int {
	table := make([]int, 32768)
	for i := range table {
		x := (i&0xAAAA)>>1 | (i&0x5555)<<1
		x = (x&0xCCCC)>>2 | (x&0x3333)<<2
		x = (x&0xF0F0)>>4 | (x&0x0F0F)<<4
		table[i] = ((x&0xFF00)>>8 | (x&0x00FF)<<8) >> 1
	}
	return table
}

func fixedTrees() ([]int, []int) {
	lengths, dists := make([]int, 288), make([]int, 32)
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
	for i := range dists {
		dists[i] = 5
	}
	return lengths, dists
}

// huffmanMap gives each symbol its code, bit reversed, from the code lengths.
func huffmanMap(lengths []int, maxBits int) []int {
	count := make([]int, maxBits)
	for _, l := range lengths {
		if l != 0 {
			count[l-1]++
		}
	}
	next := make([]int, maxBits)
	for i := 1; i < maxBits; i++ {
		next[i] = (next[i-1] + count[i-1]) << 1
	}
	codes := make([]int, len(lengths))
	for i, l := range lengths {
		if l != 0 {
			codes[i] = reversed[next[l-1]] >> (15 - l)
			next[l-1]++
		}
	}
	return codes
}

func orByte(d []byte, o, v int) {
	if o < len(d) {
		d[o] |= byte(v)
	}
}

func writeBits(d []byte, p, v int) {
	v <<= p & 7
	o := p / 8
	orByte(d, o, v)
	orByte(d, o+1, v>>8)
}

func writeBits16(d []byte, p, v int) {
	v <<= p & 7
	o := p / 8
	orByte(d, o, v)
	orByte(d, o+1, v>>8)
	orByte(d, o+2, v>>16)
}

type node struct {
	symbol, freq int
	left, right  *node
}

// huffmanTree gives the code lengths, at most maxBits, for a frequency table.
// The result has room for every symbol of the table.
func huffmanTree(freqs []int, maxBits int) (lengths []int, bits int) {
	var t []*node
	for i, f := range freqs {
		if f != 0 {
			t = append(t, &node{symbol: i, freq: f})
		}
	}
	lengths = make([]int, len(freqs))
	s := len(t)
	if s <= 1 {
		c := 0
		if s == 1 {
			c = t[0].symbol
		}
		lengths[c] = 1
		return lengths, 1
	}
	t2 := slices.Clone(t)
	slices.SortStableFunc(t, func(a, b *node) int { return a.freq - b.freq })
	t = append(t, &node{symbol: -1, freq: 25001})
	l, r, i0, i1, i2 := t[0], t[1], 0, 1, 2
	t[0] = &node{symbol: -1, freq: l.freq + r.freq, left: l, right: r}
	take := func(fromMade bool) *node {
		if fromMade {
			i0++
			return t[i0-1]
		}
		i2++
		return t[i2-1]
	}
	for i1 != s-1 {
		l = take(t[i0].freq < t[i2].freq)
		r = take(i0 != i1 && t[i0].freq < t[i2].freq)
		t[i1] = &node{symbol: -1, freq: l.freq + r.freq, left: l, right: r}
		i1++
	}
	deepest := depths(t[i1-1], lengths, 0)
	if deepest > maxBits {
		i, debt := 0, 0
		shift := deepest - maxBits
		cost := 1 << shift
		slices.SortStableFunc(t2, func(a, b *node) int {
			if d := lengths[b.symbol] - lengths[a.symbol]; d != 0 {
				return d
			}
			return a.freq - b.freq
		})
		for ; i < s; i++ {
			symbol := t2[i].symbol
			if lengths[symbol] <= maxBits {
				break
			}
			debt += cost - 1<<(deepest-lengths[symbol])
			lengths[symbol] = maxBits
		}
		debt >>= shift
		for debt > 0 {
			symbol := t2[i].symbol
			if lengths[symbol] < maxBits {
				debt -= 1 << (maxBits - lengths[symbol] - 1)
				lengths[symbol]++
			} else {
				i++
			}
		}
		for ; i >= 0 && debt != 0; i-- {
			symbol := t2[i].symbol
			if lengths[symbol] == maxBits {
				lengths[symbol]--
				debt++
			}
		}
		deepest = maxBits
	}
	return lengths, deepest
}

func depths(n *node, lengths []int, d int) int {
	if n.symbol == -1 {
		return max(depths(n.left, lengths, d+1), depths(n.right, lengths, d+1))
	}
	lengths[n.symbol] = d
	return d
}

// runLengths encodes code lengths with the repeat codes of DEFLATE: code in the
// low five bits, the repeat count above.
func runLengths(c []int) (codes []int, n int) {
	s := len(c)
	for s != 0 {
		s--
		if c[s] != 0 {
			break
		}
	}
	s++
	at := func(i int) int {
		if i < len(c) {
			return c[i]
		}
		return -1
	}
	current, streak := c[0], 1
	write := func(v int) { codes = append(codes, v) }
	for i := 1; i <= s; i++ {
		if at(i) == current && i != s {
			streak++
			continue
		}
		if current == 0 && streak > 2 {
			for ; streak > 138; streak -= 138 {
				write(32754)
			}
			if streak > 2 {
				if streak > 10 {
					write((streak-11)<<5 | 28690)
				} else {
					write((streak-3)<<5 | 12305)
				}
				streak = 0
			}
		} else if streak > 3 {
			write(current)
			streak--
			for ; streak > 6; streak -= 6 {
				write(8304)
			}
			if streak > 2 {
				write((streak-3)<<5 | 8208)
				streak = 0
			}
		}
		for ; streak > 0; streak-- {
			write(current)
		}
		streak = 1
		current = at(i)
	}
	return codes, s
}

func codedBits(freqs, lengths []int) int {
	total := 0
	for i, l := range lengths {
		total += freqs[i] * l
	}
	return total
}

// storedBlock writes data uncompressed and returns the new bit position.
func storedBlock(out []byte, pos int, data []byte) int {
	s := len(data)
	o := (pos + 2 + 7) / 8
	out[o] = byte(s)
	out[o+1] = byte(s >> 8)
	out[o+2] = out[o] ^ 255
	out[o+3] = out[o+1] ^ 255
	copy(out[o+4:], data)
	return (o + 4 + s) * 8
}

type block struct {
	symbols            []int
	lengthFreq         [288]int
	distFreq           [32]int
	extraBits, matches int
}

func writeBlock(data, out []byte, final bool, b *block, start, size, p int) int {
	if final {
		writeBits(out, p, 1)
	}
	p++
	b.lengthFreq[256]++
	lengthTree, lengthBits := huffmanTree(b.lengthFreq[:], 15)
	distTree, distBits := huffmanTree(b.distFreq[:], 15)
	lengthRuns, lengthCount := runLengths(lengthTree)
	distRuns, distCount := runLengths(distTree)
	var codeFreq [19]int
	for _, c := range lengthRuns {
		codeFreq[c&31]++
	}
	for _, c := range distRuns {
		codeFreq[c&31]++
	}
	codeTree, codeBits := huffmanTree(codeFreq[:], 7)
	codeCount := 19
	for codeCount > 4 && codeTree[codeOrder[codeCount-1]] == 0 {
		codeCount--
	}
	stored := (size + 5) << 3
	fixed := codedBits(b.lengthFreq[:], fixedLengths) + codedBits(b.distFreq[:], fixedDists) + b.extraBits
	dynamic := codedBits(b.lengthFreq[:], lengthTree) + codedBits(b.distFreq[:], distTree) + b.extraBits + 14 + 3*codeCount +
		codedBits(codeFreq[:], codeTree) + 2*codeFreq[16] + 3*codeFreq[17] + 7*codeFreq[18]
	if start >= 0 && stored <= fixed && stored <= dynamic {
		return storedBlock(out, p, data[start:min(start+size, len(data))])
	}
	lm, ll, dm, dl := fixedLengthMap, fixedLengths, fixedDistMap, fixedDists
	kind := 1
	if dynamic < fixed {
		kind = 2
	}
	writeBits(out, p, kind)
	p += 2
	if dynamic < fixed {
		lm, ll = huffmanMap(lengthTree, lengthBits), lengthTree
		dm, dl = huffmanMap(distTree, distBits), distTree
		codeMap := huffmanMap(codeTree, codeBits)
		writeBits(out, p, lengthCount-257)
		writeBits(out, p+5, distCount-1)
		writeBits(out, p+10, codeCount-4)
		p += 14
		for i := range codeCount {
			writeBits(out, p+3*i, codeTree[codeOrder[i]])
		}
		p += 3 * codeCount
		for _, runs := range [][]int{lengthRuns, distRuns} {
			for _, c := range runs {
				code := c & 31
				writeBits(out, p, codeMap[code])
				p += codeTree[code]
				if code > 15 {
					writeBits(out, p, (c>>5)&127)
					p += c >> 12
				}
			}
		}
	}
	for _, symbol := range b.symbols {
		if symbol <= 255 {
			writeBits16(out, p, lm[symbol])
			p += ll[symbol]
			continue
		}
		length := (symbol >> 18) & 31
		writeBits16(out, p, lm[length+257])
		p += ll[length+257]
		if length > 7 {
			writeBits(out, p, (symbol>>23)&31)
			p += lengthExtra[length]
		}
		dist := symbol & 31
		writeBits16(out, p, dm[dist])
		p += dl[dist]
		if dist > 3 {
			writeBits16(out, p, (symbol>>5)&8191)
			p += distExtra[dist]
		}
	}
	writeBits16(out, p, lm[256])
	return p + ll[256]
}

// state is what one call of compress hands to the next on the same stream.
type state struct {
	// z is how much of the buffer holds data, w what has been written (-1 for
	// nothing yet), i what has been hashed, r the bits of the unfinished byte.
	z, w, i, r int
	last       bool
	head, prev []uint16
}

func compress(dat []byte, level, hashBits int, st *state) []byte {
	s := st.z
	out := make([]byte, s+5*(1+(s+6999)/7000))
	last := st.last
	pos := st.r & 7
	written := max(st.w, 0)
	if level == 0 {
		lastBit := 0
		if last {
			lastBit = 1
		}
		for i := written; i < max(s, written+lastBit); i += 65535 {
			end := i + 65535
			if end >= s {
				out[pos/8] = byte(lastBit)
				end = s
			}
			pos = storedBlock(out, pos+1, dat[min(i, end):end])
		}
		st.i = s
		return out[:(pos+7)/8]
	}

	if pos != 0 {
		out[0] = byte(st.r >> 3)
	}
	option := levels[level-1]
	nice, chain := option>>13, option&8191
	mask := 1<<hashBits - 1
	prev, head := st.prev, st.head
	if prev == nil {
		prev = make([]uint16, 32768)
	}
	if head == nil {
		head = make([]uint16, mask+1)
	}
	shift1 := (hashBits + 2) / 3
	shift2 := 2 * shift1
	// Beyond the buffer a byte reads as nothing: 0 in the hash, and unequal to
	// any byte in a comparison.
	get := func(i int) int {
		if i < 0 || i >= len(dat) {
			return 0
		}
		return int(dat[i])
	}
	hash := func(i int) int { return (get(i) ^ get(i+1)<<shift1 ^ get(i+2)<<shift2) & mask }

	b := &block{symbols: make([]int, 0, 25000)}
	count, start := 0, written
	add := func(symbol int) {
		if len(b.symbols) < 25000 {
			b.symbols = append(b.symbols, symbol)
		}
	}
	literal := func(i int) {
		add(int(dat[i]))
		b.lengthFreq[dat[i]]++
	}
	i := st.i
	for ; i+2 < s; i++ {
		hv := hash(i)
		imod := i & 32767
		pimod := int(head[hv])
		prev[imod] = uint16(pimod)
		head[hv] = uint16(imod)
		if written > i {
			continue
		}
		rem := s - i
		if (count > 7000 || len(b.symbols) > 24576) && (rem > 423 || !last) {
			pos = writeBlock(dat, out, false, b, start, i-start, pos)
			*b = block{symbols: b.symbols[:0]}
			count, start = 0, i
		}
		length, dist, tries := 2, 0, chain
		dif := (imod - pimod) & 32767
		if rem > 2 && hv == hash(i-dif) {
			enough := min(nice, rem) - 1
			maxDist := min(32767, i)
			maxLength := min(258, rem)
			for dif <= maxDist {
				tries--
				if tries == 0 || imod == pimod {
					break
				}
				if i+length < len(dat) && dat[i+length] == dat[i+length-dif] {
					n := 0
					for n < maxLength && dat[i+n] == dat[i+n-dif] {
						n++
					}
					if n > length {
						length, dist = n, dif
						if n > enough {
							break
						}
						// search on from the rarest two bytes within the match
						rarest := 0
						for j := range min(dif, n-2) {
							ti := (i - dif + j) & 32767
							if gap := (ti - int(prev[ti])) & 32767; gap > rarest {
								rarest, pimod = gap, ti
							}
						}
					}
				}
				imod = pimod
				pimod = int(prev[imod])
				dif += (imod - pimod) & 32767
			}
		}
		if dist == 0 {
			literal(i)
			continue
		}
		lc, dc := lengthCode[length], distCode[dist]
		add(268435456 | lc<<18 | dc)
		b.extraBits += lengthExtra[lc&31] + distExtra[dc&31]
		b.lengthFreq[257+lc&31]++
		b.distFreq[dc&31]++
		written = i + length
		count++
	}
	for i = max(i, written); i < s; i++ {
		literal(i)
	}
	pos = writeBlock(dat, out, last, b, start, i-start, pos)
	if !last {
		st.r = pos&7 | int(out[pos/8])<<3
		pos -= 7
		st.head, st.prev, st.i = head, prev, i
	}
	return out[:(pos+7)/8]
}

// hashBitsFor is fflate's choice for data compressed in one piece.
func hashBitsFor(n int) int {
	return int(math.Ceil(max(8, min(13, math.Log(float64(n)))) * 1.5))
}

func deflate(data []byte, level int) []byte {
	return compress(data, level, hashBitsFor(len(data)), &state{z: len(data), last: true})
}

// stream is fflate's Deflate: data is pushed in pieces and comes out in blocks.
type stream struct {
	level int
	buf   []byte
	st    state
}

func newStream(level int) *stream {
	return &stream{level: level, buf: make([]byte, 98304), st: state{w: -1}}
}

func (d *stream) run(final bool, out func([]byte)) {
	hashBits := 20
	if final {
		hashBits = hashBitsFor(len(d.buf))
	}
	d.st.last = final
	out(compress(d.buf, d.level, hashBits, &d.st))
}

func (d *stream) push(chunk []byte, final bool, out func([]byte)) {
	end := len(chunk) + d.st.z
	if end > len(d.buf) {
		if end > 2*len(d.buf)-32768 {
			grown := make([]byte, end&-32768)
			copy(grown, d.buf[:d.st.z])
			d.buf = grown
		}
		split := len(d.buf) - d.st.z
		copy(d.buf[d.st.z:], chunk[:split])
		rest := chunk[split:]
		if len(rest) < 32768 {
			// A big chunk is not needed any more while it is compressed.
			rest = bytes.Clone(rest)
		}
		chunk = nil
		d.st.z = len(d.buf)
		d.run(false, out)
		copy(d.buf, d.buf[len(d.buf)-32768:])
		copy(d.buf[32768:], rest)
		d.st.z = len(rest) + 32768
		d.st.i, d.st.w = 32766, 32768
	} else {
		copy(d.buf[d.st.z:], chunk)
		d.st.z = end
	}
	// Until the buffer has overflowed once, fflate compares with a w it has
	// not set, and so holds everything back.
	if d.st.w >= 0 && d.st.z > d.st.w+8191 || final {
		d.run(final, out)
		d.st.w = d.st.i
		d.st.i -= 2
	}
}
