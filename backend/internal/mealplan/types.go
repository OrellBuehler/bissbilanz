// Package mealplan is $lib/meal-plan: the planned week and its shopping list.
package mealplan

type PlannedMeal struct {
	ID             string   `json:"id"`
	Date           string   `json:"date"`
	MealType       string   `json:"mealType"`
	FoodID         *string  `json:"foodId"`
	RecipeID       *string  `json:"recipeId"`
	Servings       float64  `json:"servings"`
	People         float64  `json:"people"`
	CookedServings *float64 `json:"cookedServings"`
	LeftoverOfID   *string  `json:"leftoverOfId"`
	QuickName      *string  `json:"quickName"`
	QuickCalories  *float64 `json:"quickCalories"`
	QuickProtein   *float64 `json:"quickProtein"`
	QuickCarbs     *float64 `json:"quickCarbs"`
	QuickFat       *float64 `json:"quickFat"`
	QuickFiber     *float64 `json:"quickFiber"`
	Name           string   `json:"name"`
	Calories       *float64 `json:"calories"`
	Protein        *float64 `json:"protein"`
	Carbs          *float64 `json:"carbs"`
	Fat            *float64 `json:"fat"`
	Fiber          *float64 `json:"fiber"`
	Logged         bool     `json:"logged"`
}

type PlanFood struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Brand       *string  `json:"brand"`
	ServingSize float64  `json:"servingSize"`
	ServingUnit string   `json:"servingUnit"`
	Labels      []string `json:"labels"`
}

type Ingredient struct {
	FoodID      string  `json:"foodId"`
	Quantity    float64 `json:"quantity"`
	ServingUnit string  `json:"servingUnit"`
}

type PlanRecipe struct {
	ID            string       `json:"id"`
	Name          string       `json:"name"`
	TotalServings float64      `json:"totalServings"`
	Ingredients   []Ingredient `json:"ingredients"`
}

type ShoppingUse struct {
	Date     string   `json:"date"`
	MealType string   `json:"mealType"`
	Name     *string  `json:"name"`
	Amount   *float64 `json:"amount"`
	Count    *float64 `json:"count"`
}

type ShoppingItem struct {
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Key      string        `json:"key"`
	Amount   *float64      `json:"amount"`
	Unit     *string       `json:"unit"`
	Count    *float64      `json:"count"`
	Category string        `json:"category"`
	FromPlan bool          `json:"fromPlan"`
	Uses     []ShoppingUse `json:"uses"`
	Checked  bool          `json:"checked"`
}

type ShoppingPref struct {
	Key      string  `json:"key"`
	Name     *string `json:"name"`
	Category *string `json:"category"`
	Pantry   *bool   `json:"pantry"`
}
