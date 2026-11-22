package com.navrang.rfidscanner.ui

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import coil.load
import com.navrang.rfidscanner.R
import com.navrang.rfidscanner.network.StockItemDto

data class MissingItemWithImages(val tagNumber: Long, val itemName: String, val location: String, val imageUrl: String?)

class MissingItemsAdapter(
    private val onScanClick: (Long) -> Unit,
    private val onFindClick: ((Long) -> Unit)? = null,
) : RecyclerView.Adapter<MissingItemsAdapter.ViewHolder>() {
    private val items = mutableListOf<MissingItemWithImages>()

    class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val image: ImageView = view.findViewById(R.id.item_image)
        val name: TextView = view.findViewById(R.id.item_name)
        val tag: TextView = view.findViewById(R.id.item_tag)
        val location: TextView = view.findViewById(R.id.item_location)
        val scanButton: Button = view.findViewById(R.id.scan_this_button)
        val findButton: Button = view.findViewById(R.id.find_this_button)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_missing_product, parent, false)
        return ViewHolder(view)
    }

    override fun onBindViewHolder(holder: ViewHolder, position: Int) {
        val item = items[position]
        holder.name.text = item.itemName
        holder.tag.text = "Tag ${item.tagNumber}"
        holder.location.text = item.location
        val imageUrl = apiImageUrl(item.imageUrl)
        if (imageUrl != null) {
            holder.image.load(imageUrl) {
                crossfade(true)
                placeholder(R.color.surface_alt)
                error(R.color.surface_alt)
            }
        } else {
            holder.image.setImageResource(0)
            holder.image.setBackgroundResource(R.color.surface_alt)
        }
        holder.scanButton.setOnClickListener { onScanClick(item.tagNumber) }
        if (onFindClick != null) {
            holder.findButton.visibility = View.VISIBLE
            holder.findButton.setOnClickListener { onFindClick.invoke(item.tagNumber) }
        } else {
            holder.findButton.visibility = View.GONE
        }
    }

    override fun getItemCount() = items.size

    fun submitList(newItems: List<MissingItemWithImages>) {
        items.clear()
        items.addAll(newItems)
        notifyDataSetChanged()
    }
}
