// Navrang Jewellers — Android home-screen widget
//
// Shows the shop's gold rate plus the market figures (gold spot USD, USD/INR,
// silver 999 and chorsa per kg) from the public feed.
//
// Public endpoint (no auth):
//   https://navrangjewellers.co.in/api/rates
//
// Updates every 30 minutes (the platform minimum for updatePeriodMillis).
// Tapping the widget opens the website.

package ai.navrang.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.NumberFormat
import java.util.Locale
import java.util.concurrent.Executors

class GoldRatesWidget : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        appWidgetIds.forEach { widgetId ->
            // Render a loading state immediately so the widget is never blank.
            appWidgetManager.updateAppWidget(widgetId, loadingViews(context))
        }

        val pendingResult = goAsync()
        val executor = Executors.newSingleThreadExecutor()
        executor.execute {
            try {
                val feed = fetchFeed()
                val views = if (feed != null) {
                    populatedViews(context, feed)
                } else {
                    errorViews(context)
                }
                appWidgetIds.forEach { widgetId ->
                    appWidgetManager.updateAppWidget(widgetId, views)
                }
            } finally {
                executor.shutdown()
                pendingResult.finish()
            }
        }
    }

    // ---------------------------------------------------------------- network

    private data class Feed(
        val gold10g: String,
        val goldUsd: String?,
        val usdInr: String?,
        val silver999: String?,
        val chorsa: String?
    )

    private fun fetchFeed(): Feed? {
        return try {
            val url = URL("https://navrangjewellers.co.in/api/rates")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 15000
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode != 200) return null

            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val root = JSONObject(body)
            val rates = root.optJSONObject("rates") ?: return null
            val market = root.optJSONObject("market")

            fun ltp(container: JSONObject?, key: String): String? {
                val item = container?.optJSONObject(key) ?: return null
                if (item.isNull("ltp")) return null
                val n = item.optDouble("ltp", Double.NaN)
                return if (n.isNaN()) null else n.toString()
            }

            val gold = ltp(rates, "10g") ?: return null

            Feed(
                gold10g = gold,
                goldUsd = ltp(market, "GOLD\$"),
                usdInr = ltp(market, "\$"),
                silver999 = ltp(market, "1k999"),
                chorsa = ltp(market, "1k-98.2")
            )
        } catch (e: Exception) {
            null
        }
    }

    // ---------------------------------------------------------------- format

    private fun inr(value: String?): String {
        val n = value?.toDoubleOrNull() ?: return "—"
        val f = NumberFormat.getNumberInstance(Locale("en", "IN"))
        f.maximumFractionDigits = 0
        return "₹" + f.format(n)
    }

    private fun usd(value: String?): String {
        val n = value?.toDoubleOrNull() ?: return "—"
        return String.format(Locale.US, "$%.2f", n)
    }

    // ---------------------------------------------------------------- views

    private fun openSitePendingIntent(context: Context): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://navrangjewellers.co.in/"))
        return PendingIntent.getActivity(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun baseViews(context: Context): RemoteViews =
        RemoteViews(context.packageName, R.layout.widget_gold).apply {
            setOnClickPendingIntent(R.id.widget_root, openSitePendingIntent(context))
        }

    private fun loadingViews(context: Context): RemoteViews =
        baseViews(context).apply {
            setTextViewText(R.id.status_text, "refreshing…")
            setTextViewText(R.id.gold_10g, "—")
            setTextViewText(R.id.gold_usd, "—")
            setTextViewText(R.id.usd_inr, "—")
            setTextViewText(R.id.silver_999, "—")
            setTextViewText(R.id.chorsa, "—")
        }

    private fun populatedViews(context: Context, feed: Feed): RemoteViews =
        baseViews(context).apply {
            setTextViewText(R.id.status_text, "live")
            setTextViewText(R.id.gold_10g, inr(feed.gold10g))
            setTextViewText(R.id.gold_usd, usd(feed.goldUsd))
            setTextViewText(R.id.usd_inr, usd(feed.usdInr))
            setTextViewText(R.id.silver_999, inr(feed.silver999))
            setTextViewText(R.id.chorsa, inr(feed.chorsa))
        }

    private fun errorViews(context: Context): RemoteViews =
        baseViews(context).apply {
            setTextViewText(R.id.status_text, "rates unavailable")
            setTextViewText(R.id.gold_10g, "—")
            setTextViewText(R.id.gold_usd, "—")
            setTextViewText(R.id.usd_inr, "—")
            setTextViewText(R.id.silver_999, "—")
            setTextViewText(R.id.chorsa, "—")
        }
}