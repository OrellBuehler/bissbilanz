package com.bissbilanz.android.widget

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontFamily
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import kotlinx.serialization.json.Json

internal data class FavoriteTile(
    val id: String,
    val name: String,
    /** The food's photo, or null for a tile that shows its initial. */
    val imageProvider: ImageProvider?,
    val logged: Boolean,
)

internal data class FavoritesData(
    val tiles: List<FavoriteTile>,
    val askForMeal: Boolean,
)

private const val FAVORITE_COLUMNS = 5
private const val FAVORITE_MAX_ROWS = 4
private val MaxTile = 52.dp
private val MinTile = 40.dp
private val TileGap = 6.dp
private val GridPadding = 8.dp
private val TileRadius = 10.dp

/**
 * A grid of favorite foods, one tap each to log. Photos where the food has one; otherwise
 * the initial on the raised fill. Free slots are hairline outlines with the accent "+".
 */
class FavoritesWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideWidgetData(context, id, { loadFavorites(context) }) { data ->
            if (data == null) SignedOutWidgetContent() else FavoritesContent(data)
        }
    }

    companion object {
        suspend fun updateAllWidgets(context: Context) = refreshWidgets(context, FavoritesWidget())
    }
}

/** Null when signed out. Bitmaps are decoded here: a widget cannot load anything while it draws. */
private suspend fun loadFavorites(context: Context): FavoritesData? {
    if (!widgetsSignedIn()) return null
    val koin =
        org.koin.java.KoinJavaComponent
            .getKoin()
    val db = koin.get<UserDataDatabase>()
    val json = koin.get<Json>()

    val rows = db.userDataDatabaseQueries.selectFavorites().executeAsList()
    val favorites = rows.mapNotNull { json.decodeOrNull<Food>(it.jsonData) }

    val tiles =
        favorites.map { food ->
            val photo =
                WidgetFoodImages
                    .cached(context, food.id)
                    ?.let { BitmapFactory.decodeFile(it.absolutePath) }
                    ?.let { ImageProvider(it) }
            FavoriteTile(food.id, food.name, photo, LogFavoriteFoodAction.isRecentlyLogged(food.id))
        }
    return FavoritesData(tiles, tilesAlwaysAskForMeal(db, json))
}

/** The tile size and the number of rows a grid of five columns gets at a widget size. */
internal data class FavoritesGrid(
    val tile: Dp,
    val rows: Int,
)

/**
 * Five columns of tiles up to 52dp, as many rows as the height holds (up to four). A widget
 * just short of two full rows (its 120dp minimum) gets two rows of slightly smaller tiles.
 */
internal fun favoritesGrid(
    width: Dp,
    height: Dp,
): FavoritesGrid {
    val fitWidth = (width - GridPadding * 2 - TileGap * (FAVORITE_COLUMNS - 1)) / FAVORITE_COLUMNS
    val tile = min(MaxTile, fitWidth)
    val rows = ((height - GridPadding * 2 + TileGap) / (tile + TileGap)).toInt().coerceIn(1, FAVORITE_MAX_ROWS)
    val twoRowTile = (height - GridPadding * 2 - TileGap) / 2
    if (rows == 1 && twoRowTile >= MinTile) return FavoritesGrid(min(tile, twoRowTile), 2)
    return FavoritesGrid(tile, rows)
}

@Composable
internal fun FavoritesContent(data: FavoritesData) {
    val context = localizedContext()
    if (data.tiles.isEmpty()) {
        WidgetMessage(context.getString(R.string.favorites_widget_empty), actionStartActivity<MainActivity>())
        return
    }
    val size = LocalSize.current
    val grid = favoritesGrid(size.width, size.height)
    val openFavorites = actionStartActivity(openAppIntent(context, WidgetRoutes.FAVORITES))

    WidgetSurface(
        onClick = null,
        modifier = GlanceModifier.padding(GridPadding),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (row in 0 until grid.rows) {
            if (row > 0) Spacer(modifier = GlanceModifier.height(TileGap))
            Row(modifier = GlanceModifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                for (col in 0 until FAVORITE_COLUMNS) {
                    if (col > 0) Spacer(modifier = GlanceModifier.width(TileGap))
                    val tile = data.tiles.getOrNull(row * FAVORITE_COLUMNS + col)
                    if (tile == null) {
                        EmptyTile(grid.tile, context.getString(R.string.favorites_widget_add), openFavorites)
                    } else {
                        val action =
                            if (data.askForMeal) {
                                openFavorites
                            } else {
                                actionRunCallback<LogFavoriteFoodAction>(actionParametersOf(FoodIdKey to tile.id, FoodNameKey to tile.name))
                            }
                        FoodTile(tile, grid.tile, action, context)
                    }
                }
            }
        }
    }
}

@Composable
private fun FoodTile(
    tile: FavoriteTile,
    size: Dp,
    onClick: Action,
    context: Context,
) {
    val photo = tile.imageProvider
    if (photo != null && !tile.logged) {
        Image(
            provider = photo,
            contentDescription = tile.name,
            contentScale = ContentScale.Crop,
            modifier =
                GlanceModifier
                    .size(size)
                    .cornerRadius(TileRadius)
                    .clickable(onClick),
        )
        return
    }
    Box(
        modifier =
            GlanceModifier
                .size(size)
                .background(ImageProvider(R.drawable.widget_tile_raised))
                .cornerRadius(TileRadius)
                .semantics {
                    contentDescription =
                        if (tile.logged) context.getString(R.string.favorites_widget_logged, tile.name) else tile.name
                }.clickable(onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (tile.logged) {
            Image(
                provider = ImageProvider(R.drawable.ic_widget_check),
                contentDescription = null,
                colorFilter = ColorFilter.tint(WidgetColors.positive),
                modifier = GlanceModifier.size(WidgetDimens.Glyph),
            )
        } else {
            Text(
                text =
                    tile.name
                        .firstOrNull()
                        ?.uppercaseChar()
                        ?.toString() ?: "?",
                style = TextStyle(color = WidgetColors.ink, fontSize = 17.sp, fontFamily = FontFamily("sans-serif-medium")),
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun EmptyTile(
    size: Dp,
    description: String,
    onClick: Action,
) {
    Box(
        modifier =
            GlanceModifier
                .size(size)
                .background(ImageProvider(R.drawable.widget_tile_empty))
                .cornerRadius(TileRadius)
                .clickable(onClick),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            provider = ImageProvider(R.drawable.ic_widget_add),
            contentDescription = description,
            colorFilter = ColorFilter.tint(WidgetColors.accent),
            modifier = GlanceModifier.size(18.dp),
        )
    }
}
