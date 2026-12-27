package claude

import (
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// A port of the SDK's _vendor/partial-json-parser, which reads the input of a
// tool call while it is still arriving. Bytes stand for its characters: all it
// looks at is ASCII, and whatever else there is outside a string is skipped.

type jsonToken struct {
	kind, value string
	// unterminated marks a number that runs to the very end of the input.
	unterminated bool
}

func isDigit(c byte) bool  { return c >= '0' && c <= '9' }
func isLetter(c byte) bool { return c|0x20 >= 'a' && c|0x20 <= 'z' }

func tokenize(input string) []jsonToken {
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
		case c == '\\':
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
			if value == "true" || value == "false" || value == "null" {
				add("name", value)
			} else {
				current++
			}
		default:
			current++
		}
	}
	return tokens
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

func unstrip(tokens []jsonToken) []jsonToken {
	var tail []string
	// splice(lastIndexOf(x), 1) removes the last element when x is not there.
	drop := func(x string) {
		i := len(tail) - 1
		for j := len(tail) - 1; j >= 0; j-- {
			if tail[j] == x {
				i = j
				break
			}
		}
		if i >= 0 {
			tail = slices.Delete(tail, i, i+1)
		}
	}
	for _, t := range tokens {
		switch {
		case t.kind == "brace" && t.value == "{":
			tail = append(tail, "}")
		case t.kind == "brace":
			drop("}")
		case t.kind == "paren" && t.value == "[":
			tail = append(tail, "]")
		case t.kind == "paren":
			drop("]")
		}
	}
	for i := len(tail) - 1; i >= 0; i-- {
		kind := "brace"
		if tail[i] == "]" {
			kind = "paren"
		}
		tokens = append(tokens, jsonToken{kind: kind, value: tail[i]})
	}
	return tokens
}

// partialParse is partialParse of the SDK.
func partialParse(input string) (any, error) {
	var out strings.Builder
	for _, t := range unstrip(strip(tokenize(input))) {
		if t.kind == "string" {
			out.WriteString(`"` + t.value + `"`)
		} else {
			out.WriteString(t.value)
		}
	}
	return js.Parse([]byte(out.String()))
}
