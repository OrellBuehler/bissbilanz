package chat

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const sseRetryMs = "3000"

func formatSSEEvent(record *js.Object) []byte {
	seq, _ := record.Get("seq").(float64)
	out := []byte("id: " + js.NumberString(seq) + "\nevent: " + str(record.Get("type")) + "\ndata: ")
	out = append(out, js.Stringify(record)...)
	return append(out, "\n\n"...)
}

type sseTiming struct{ heartbeat, poll, maxDuration time.Duration }

var defaultTiming = sseTiming{config.ChatSSEHeartbeat, config.ChatSSEPoll, config.ChatSSEMaxDuration}

type openStream struct{ close context.CancelFunc }

// Open streams per user, oldest first. A new stream beyond the cap closes the
// oldest one (usually a connection the client already gave up on).
var streams = struct {
	sync.Mutex
	open map[string][]*openStream
}{open: map[string][]*openStream{}}

func register(userID string, close context.CancelFunc) (unregister func()) {
	streams.Lock()
	defer streams.Unlock()
	entry := &openStream{close}
	open := append(streams.open[userID], entry)
	for len(open) > config.MaxChatEventStreamsPerUser {
		open[0].close()
		open = open[1:]
	}
	streams.open[userID] = open
	return func() {
		streams.Lock()
		defer streams.Unlock()
		rest := slices.DeleteFunc(streams.open[userID], func(s *openStream) bool { return s == entry })
		if len(rest) == 0 {
			delete(streams.open, userID)
			return
		}
		streams.open[userID] = rest
	}
}

// eventStream is chatEventStream: the server-sent events of one conversation,
// everything after after from the database, then new events as they are written
// (woken in-process, with a database poll as a fallback). A comment line every
// heartbeat keeps proxies and idle timeouts from closing the connection; the
// stream ends after maxDuration and the client reconnects with Last-Event-ID.
func eventStream(userID, conversationID string, after float64, timing sseTiming) func(context.Context, web.Flusher) error {
	return func(client context.Context, w web.Flusher) error {
		open, stop := context.WithTimeout(client, timing.maxDuration)
		defer stop()
		wake := make(chan struct{}, 1)
		defer subscribeConversation(conversationID, func() {
			select {
			case wake <- struct{}{}:
			default:
			}
		})()
		heartbeat := time.NewTicker(timing.heartbeat)
		defer heartbeat.Stop()
		poll := time.NewTicker(timing.poll)
		defer poll.Stop()
		defer register(userID, stop)()

		send := func(data []byte) bool {
			if open.Err() != nil {
				return false
			}
			_, err := w.Write(data)
			if err == nil {
				err = w.Flush()
			}
			if err != nil {
				report.Breadcrumb(client, "chat-sse", "SSE write after close", false, map[string]any{"error": err.Error()})
				stop()
			}
			return err == nil
		}
		cursor := after
		pull := func() bool {
			for open.Err() == nil {
				events, err := listEvents(context.WithoutCancel(client), app.DB(), conversationID, cursor, config.ChatEventsPageLimit)
				if err != nil {
					report.Error(client, err, report.Job("chat-sse"))
					return false
				}
				for _, e := range events {
					if !send(formatSSEEvent(e)) {
						return false
					}
					cursor, _ = e.Get("seq").(float64)
				}
				if len(events) < config.ChatEventsPageLimit {
					break
				}
			}
			return true
		}
		if !send([]byte("retry: "+sseRetryMs+"\n\n")) || !pull() {
			return nil
		}
		for {
			select {
			case <-open.Done():
				return nil
			case <-heartbeat.C:
				if !send([]byte(": ping\n\n")) {
					return nil
				}
			case <-wake:
				if !pull() {
					return nil
				}
			case <-poll.C:
				if !pull() {
					return nil
				}
			}
		}
	}
}

// EventStream is the response body of a conversation's events.
func EventStream(userID, conversationID string, after float64) func(context.Context, web.Flusher) error {
	return eventStream(userID, conversationID, after, defaultTiming)
}
