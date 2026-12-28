// Package routes is /api/ai-tasks: the queue of meals the user wants logged.
package routes

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/tasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const maxPhotos = 10

func Routes(r *web.Router) {
	r.Handle("/api/ai-tasks", web.Methods{GET: api.Authed(list), POST: api.Authed(create)})
	r.Handle("/api/ai-tasks/[id]", web.Methods{PATCH: api.WithResource(update), DELETE: api.WithResource(remove)})
	r.Handle("/api/ai-tasks/[id]/replies", web.Methods{POST: replies(api.WithResource(reply))})
	r.Handle("/api/ai-tasks/[id]/proposal/accept", web.Methods{POST: api.WithResource(accept)})
	r.Handle("/api/ai-tasks/photo", web.Methods{POST: api.Authed(photo)})
	r.Handle("/api/ai-tasks/acknowledge", web.Methods{POST: api.Authed(acknowledge)})
}

// stringList is an optional array of strings: nil when it was left out.
func stringList(v any) []string {
	list, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, len(list))
	for i, item := range list {
		out[i], _ = item.(string)
	}
	return out
}

func optionalInt(v any) *int {
	n, ok := v.(float64)
	if !ok {
		return nil
	}
	i := int(n)
	return &i
}

func list(e *web.Event, userID string) (*web.Response, error) {
	query := js.NewObject()
	for _, key := range []string{"status", "acknowledged"} {
		if value, ok := e.Query().Get(key); ok {
			query.Set(key, value)
		}
	}
	for _, key := range []string{"limit", "offset"} {
		if value, ok := e.Query().Get(key); ok {
			query.Set(key, value)
		} else {
			query.Set(key, nil)
		}
	}
	input, err := api.Check[*js.Object]("aiTaskListQuerySchema", query)
	if err != nil {
		return nil, err
	}
	options := aitasks.ListOptions{Limit: optionalInt(input.Get("limit")), Offset: optionalInt(input.Get("offset"))}
	options.Status, _ = input.Get("status").(string)
	if acknowledged, ok := input.Get("acknowledged").(bool); ok {
		options.Acknowledged = &acknowledged
	}
	rows, total, err := aitasks.List(e.Ctx(), userID, options)
	if err != nil {
		return nil, err
	}
	serialized, err := tasks.Serialize(e.Ctx(), rows)
	if err != nil {
		return nil, err
	}
	return web.JSON(js.NewObject("tasks", serialized, "total", total)), nil
}

func create(e *web.Event, userID string) (*web.Response, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	task, err := aitasks.Create(e.Ctx(), userID, body)
	if err != nil {
		return nil, err
	}
	background := context.WithoutCancel(e.Ctx())
	report.Go("claude-enqueue", func() { tasks.Enqueue(background, userID, task.ID) })
	return web.JSONStatus(201, js.NewObject("task", aitasks.Serialize(task, nil, nil))), nil
}

var contentFields = []string{"description", "photoUrls", "date", "mealType", "eatenAt"}

func update(e *web.Event, r api.Resource) (*web.Response, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	task, err := aitasks.Update(e.Ctx(), r.UserID, r.ID, body, r.EditedAt)
	if err != nil {
		return nil, err
	}
	fields, ok := body.(*js.Object)
	if !ok {
		fields = js.NewObject()
	}
	contentEdited := false
	for _, field := range contentFields {
		contentEdited = contentEdited || fields.Has(field)
	}
	var updated *js.Object
	if task != nil {
		if task.Status == "pending" && (contentEdited || fields.Get("status") == "pending") {
			if err := tasks.RequeueForEditedTask(e.Ctx(), r.ID, contentEdited); err != nil {
				report.Error(e.Ctx(), err, report.Job("claude-requeue"), report.Extra("taskId", r.ID))
			} else {
				tasks.Enqueue(e.Ctx(), r.UserID, r.ID)
			}
		}
		if updated, err = tasks.SerializeOne(e.Ctx(), task); err != nil {
			return nil, err
		}
	}
	return lww.Respond("task", updated, r.EditedAt, "AI task"), nil
}

func remove(e *web.Event, r api.Resource) (*web.Response, error) {
	if _, err := aitasks.Delete(e.Ctx(), r.UserID, r.ID); err != nil {
		return nil, err
	}
	return web.NoContent(), nil
}

// replies marks everything but a created reply as not to be replayed under its
// Idempotency-Key: a rejection changed nothing and depends on the moment.
func replies(handle web.Handler) web.Handler {
	return func(e *web.Event) (*web.Response, error) {
		response, err := handle(e)
		if response != nil && response.Status != 201 {
			response.Once()
		}
		return response, err
	}
}

func serialized(e *web.Event, status int, task *db.AITasksRow) (*web.Response, error) {
	out, err := tasks.SerializeOne(e.Ctx(), task)
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(status, js.NewObject("task", out)), nil
}

func reply(e *web.Event, r api.Resource) (*web.Response, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	input, err := api.Check[*js.Object]("aiTaskReplyCreateSchema", body)
	if err != nil {
		return nil, err
	}
	text, _ := input.Get("text").(string)
	task, err := tasks.PostReply(e.Ctx(), r.UserID, r.ID, text)
	var rejected *tasks.ReplyRejected
	if errors.As(err, &rejected) {
		report.Breadcrumb(e.Ctx(), "ai-task-reply", "AI task reply rejected", false, map[string]any{"code": rejected.Code})
		answer := js.NewObject("error", rejected.Message, "code", rejected.Code)
		if rejected.Code == "rate_limited" || rejected.Code == "failed_too_often" {
			return api.RateLimitedResponse(e.Ctx(), api.RateLimited(rejected.RetryAfter, ""), answer), nil
		}
		return web.JSONStatus(rejected.Status, answer), nil
	}
	if err != nil {
		return nil, err
	}
	return serialized(e, 201, task)
}

func accept(e *web.Event, r api.Resource) (*web.Response, error) {
	raw, err := e.Text()
	if err != nil {
		return nil, err
	}
	var body any = js.NewObject()
	if js.Trim(raw) != "" {
		if body, err = js.Parse([]byte(raw)); err != nil {
			return nil, api.Fail(400, "Invalid JSON body")
		}
	}
	input, err := api.Check[*js.Object]("aiTaskProposalAcceptSchema", body)
	if err != nil {
		return nil, err
	}
	task, err := tasks.AcceptProposal(e.Ctx(), r.UserID, r.ID, stringList(input.Get("itemIds")))
	if err != nil {
		return nil, err
	}
	return serialized(e, 200, task)
}

func photo(e *web.Event, userID string) (*web.Response, error) {
	form, err := images.ReadCappedForm(e, images.MaxUploadBytes*maxPhotos, nil)
	if err != nil {
		return nil, err
	}
	bad := func(message string) (*web.Response, error) {
		return web.JSONStatus(400, api.ErrorBody(message)), nil
	}
	var files []*web.File
	for _, field := range form.All("photo") {
		if field.File != nil {
			files = append(files, field.File)
		}
	}
	if len(files) == 0 {
		return bad("Missing photo file")
	}
	if len(files) > maxPhotos {
		return bad("At most " + strconv.Itoa(maxPhotos) + " photos per upload")
	}
	for _, file := range files {
		if !strings.HasPrefix(file.Type, "image/") {
			return bad("File must be an image")
		}
		if len(file.Bytes) > images.MaxUploadBytes {
			return bad("File must be 10MB or smaller")
		}
	}
	// One after the other: encoding is CPU-bound, and parallel encodes of a
	// handful of photos only trade throughput for peak memory.
	urls := []string{}
	for _, file := range files {
		url, err := images.ProcessImageBytes(e.Ctx(), file.Bytes, userID,
			images.Options{MaxDim: images.AIPhotoMaxDim, Inside: true})
		if err != nil {
			return nil, err
		}
		urls = append(urls, url)
	}
	return web.JSONStatus(201, js.NewObject("photoUrl", urls[0], "photoUrls", urls)), nil
}

func acknowledge(e *web.Event, userID string) (*web.Response, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	if body == nil {
		body = js.NewObject()
	}
	input, err := api.Check[*js.Object]("aiTaskAcknowledgeSchema", body)
	if err != nil {
		return nil, err
	}
	ids, replyIDs := stringList(input.Get("ids")), stringList(input.Get("replyIds"))
	acknowledged := 0
	if replyIDs == nil || ids != nil {
		if acknowledged, err = aitasks.Acknowledge(e.Ctx(), userID, ids); err != nil {
			return nil, err
		}
	}
	out := js.NewObject("acknowledged", acknowledged)
	if replyIDs != nil {
		replies, err := tasks.MarkRepliesRead(e.Ctx(), userID, replyIDs)
		if err != nil {
			return nil, err
		}
		out.Set("repliesAcknowledged", replies)
	}
	return web.JSON(out), nil
}
