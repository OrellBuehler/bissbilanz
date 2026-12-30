package config

import "time"

// The limits of claude/constants.ts.
const (
	TaskMaxTokens           = 16000
	RequestTimeout          = 450 * time.Second
	BudgetLockKey           = 4210731
	ToolUseOverheadTokens   = 700
	ImageTokenBound         = 1600
	StaleReservationMinutes = 10

	AITaskFeature      = "ai_task"
	AITaskReplyFeature = "ai_task_reply"
	ChatFeature        = "chat"
)

// The limits of claude/chat/constants.ts.
const (
	ChatMinOutputTokens     = 16_000
	ChatDefaultOutputTokens = 64_000
	ChatMaxOutputTokens     = 128_000
	// ChatFirstCallInputTokens is the reservation estimate (bytes / 2) of the
	// first call of a run.
	ChatFirstCallInputTokens = 65_000

	MaxConcurrentChatRuns          = 3
	MaxConcurrentChatRunsPerUser   = 2
	MaxChatMessagesPerDay          = 60
	ChatDayWindow                  = 24 * time.Hour
	MaxUserMessagesPerConversation = 40
	MaxQueuedMessagesPerChat       = 10
	MaxConversationBytes           = 1_000_000
	AutoTitleChars                 = 60
	MaxToolCallsPerResponse        = 20
	MaxUnconfirmedWritesPerRun     = 10
	MaxImagesPerConversation       = 20
	MaxConversationImageBytes      = 12_000_000
	MaxRetryAfter                  = 30 * time.Second
	ActionTTL                      = time.Hour
	ToolResultMaxChars             = 12_000
	MCPToolTimeout                 = 120 * time.Second
	ChatHeartbeatInterval          = 20 * time.Second
	ChatStaleRun                   = 60 * time.Second
	ChatSweepInterval              = 30 * time.Second
	ChatTextFlush                  = 250 * time.Millisecond
	ChatTextDeltaRetention         = 24 * time.Hour
	ChatSSEHeartbeat               = 20 * time.Second
	ChatSSEPoll                    = 5 * time.Second
	ChatSSEMaxDuration             = 10 * time.Minute
	ChatEventsPageLimit            = 500
	ChatEventsRateLimitPerMinute   = 240
	MaxChatEventStreamsPerUser     = 3
)

// RetryDelays are RETRY_DELAYS_MS.
var RetryDelays = []time.Duration{time.Second, 4 * time.Second}
