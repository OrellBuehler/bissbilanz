package claude

import (
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// A port of the SDK's _vendor/partial-json-parser, which reads the input of a
// tool call while it is still arriving. It completes JSON that is cut off; anything
// else is parsed as it is, so that it fails and is never repaired. Bytes stand for
// its characters: all it looks at is ASCII.

type jsonToken struct {
	kind, value string
	// unterminated marks a number that runs to the very end of the input.
	unterminated bool
}

func isDigit(c byte) bool  { return c >= '0' && c <= '9' }
func isLetter(c byte) bool { return c|0x20 >= 'a' && c|0x20 <= 'z' }

var jsonLiterals = []string{"true", "false", "null"}

// isTruncatedLiteral is a literal cut off by the end of the text, such as "nul".
func isTruncatedLiteral(word, rest string) bool {
	return strings.Trim(rest, " \t\n\r") == "" && slices.ContainsFunc(jsonLiterals, func(literal string) bool {
		return literal != word && strings.HasPrefix(literal, word)
	})
}

// tokenize is false when the input holds anything other than JSON tokens and
// whitespace outside its strings.
func tokenize(input string) ([]jsonToken, bool) {
	var tokens []jsonToken
	at := func(i int) byte {
		if i < len(input) {
			return input[i]
		}
		return 0
	}
	add := func(kind, value string) { tokens = append(tokens, jsonToken{kind: kind, value: value}) }
	for current := 0; current < len(input); {
		switch c := input[current]; {
		case c == ' ' || c == '\t' || c == '\n' || c == '\r':
			current++
		case c == '{' || c == '}':
			add("brace", string(c))
			current++
		case c == '[' || c == ']':
			add("paren", string(c))
			current++
		case c == ':':
			add("separator", ":")
			current++
		case c == ',':
			add("delimiter", ",")
			current++
		case c == '"':
			start := current + 1
			end, dangling := start, false
			for {
				next := strings.IndexByte(input[end:], '"')
				if next < 0 {
					dangling = true
					break
				}
				end += next
				backslashes := 0
				for i := end - 1; i >= start && input[i] == '\\'; i-- {
					backslashes++
				}
				if backslashes%2 == 0 {
					break
				}
				end++
			}
			if dangling {
				current = len(input)
			} else {
				add("string", input[start:end])
				current = end + 1
			}
		case isDigit(c) || c == '-' || c == '.':
			value := ""
			char := c
			if char == '-' {
				value += "-"
				current++
				char = at(current)
			}
			for current < len(input) && (isDigit(char) || char == '.' || char == 'e' || char == 'E' ||
				((char == '-' || char == '+') && (strings.HasSuffix(value, "e") || strings.HasSuffix(value, "E")))) {
				value += string(rune(char))
				current++
				char = at(current)
			}
			tokens = append(tokens, jsonToken{kind: "number", value: value, unterminated: current == len(input)})
		case isLetter(c):
			value := ""
			for current < len(input) && isLetter(input[current]) {
				value += input[current : current+1]
				current++
			}
			if slices.Contains(jsonLiterals, value) {
				add("name", value)
			} else if !isTruncatedLiteral(value, input[current:]) {
				return nil, false
			}
		default:
			return nil, false
		}
	}
	return tokens, true
}

var jsonNumber = regexp.MustCompile(`^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][-+]?[0-9]+)?$`)

func strip(tokens []jsonToken) []jsonToken {
	var open []string
	for _, t := range tokens {
		if t.kind == "brace" || t.kind == "paren" {
			if t.value == "{" || t.value == "[" {
				open = append(open, t.value)
			} else if len(open) > 0 {
				open = open[:len(open)-1]
			}
		}
	}
	innermost := ""
	if len(open) > 0 {
		innermost = open[len(open)-1]
	}
	length := len(tokens)
loop:
	for length > 0 {
		switch last := tokens[length-1]; last.kind {
		case "separator":
			length--
			continue
		case "number":
			if last.unterminated || !jsonNumber.MatchString(last.value) {
				length--
				continue
			}
		case "string":
			if innermost == "{" && length >= 2 {
				before := tokens[length-2]
				if before.kind == "delimiter" || (before.kind == "brace" && before.value == "{") {
					length--
					continue
				}
			}
		case "delimiter":
			length--
		}
		break loop
	}
	return tokens[:length]
}

// unstrip is false when a closing bracket does not match the innermost open one.
func unstrip(tokens []jsonToken) ([]jsonToken, bool) {
	var tail []jsonToken
	for _, t := range tokens {
		switch {
		case t.kind != "brace" && t.kind != "paren":
		case t.value == "{":
			tail = append(tail, jsonToken{kind: "brace", value: "}"})
		case t.value == "[":
			tail = append(tail, jsonToken{kind: "paren", value: "]"})
		case len(tail) == 0 || tail[len(tail)-1].value != t.value:
			return nil, false
		default:
			tail = tail[:len(tail)-1]
		}
	}
	slices.Reverse(tail)
	return append(tokens, tail...), true
}

func (t jsonToken) scalar() bool { return t.kind == "string" || t.kind == "number" || t.kind == "name" }

// partialParse is partialParse of the SDK.
func partialParse(input string) (any, error) {
	tokens, ok := tokenize(input)
	if ok {
		tokens, ok = unstrip(strip(tokens))
	}
	if !ok {
		return js.Parse([]byte(input))
	}
	var out strings.Builder
	for i, t := range tokens {
		// Scalars side by side stay apart, so that "12 3" still fails.
		if i > 0 && tokens[i-1].scalar() && t.scalar() {
			out.WriteByte(' ')
		}
		if t.kind == "string" {
			out.WriteString(`"` + t.value + `"`)
		} else {
			out.WriteString(t.value)
		}
	}
	return js.Parse([]byte(out.String()))
}
