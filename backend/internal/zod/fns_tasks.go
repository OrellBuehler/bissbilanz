package zod

func aiTaskHasContent(v any) bool {
	return truthy(prop(v, "description")) || truthy(prop(v, "photoUrl")) || count(prop(v, "photoUrls")) != 0
}

var _ = refine(
	"ec11381365644794cf9d33f3250f2934ede3f3458b8906ccafeaa3d916dd4c5a",
	aiTaskHasContent,
	"aiTaskCreateSchema.refine")
