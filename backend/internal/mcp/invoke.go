package mcp

import "context"

// Invoke calls a tool's handler with arguments the caller has validated, and
// returns its answer as the client would read it.
func Invoke(ctx context.Context, userID, name string, args any) (any, error) {
	out, err := run(ctx, userID, name, args)
	if err != nil {
		return nil, err
	}
	return plain(out), nil
}
