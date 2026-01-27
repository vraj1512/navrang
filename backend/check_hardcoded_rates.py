import asyncio
import sys
import os

# Add backend directory to sys.path
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from app.database import connect_to_mongodb, get_database, close_mongodb_connection
# Config is imported in database.py, but we ensure it's loaded by the app import

async def main():
    print("Connecting to database...")
    try:
        await connect_to_mongodb()
        db = get_database()

        hardcoded_rates = [7200, 7800, 6700, 6200, 4500]
        # These are the fallback values found in frontend/src/pages/orders/OrderForm.js and previously in backend

        print(f"Checking for orders with locked_gold_rate in {hardcoded_rates}...")

        query = {
            "items.locked_gold_rate": {"$in": hardcoded_rates}
        }

        count = await db.orders.count_documents(query)

        print(f"Found {count} orders with potentially hardcoded fallback rates.")

        if count > 0:
            cursor = db.orders.find(query)
            print("Details of affected orders:")
            async for order in cursor:
                print(f"- Order: {order.get('order_number', 'UNKNOWN')}, Date: {order.get('created_at', 'UNKNOWN')}")
                for item in order.get('items', []):
                    rate = item.get('locked_gold_rate')
                    if rate in hardcoded_rates:
                        print(f"    Item: {item.get('description', 'Unknown Item')}, Rate: {rate}, Purity: {item.get('purity')}")

    except Exception as e:
        print(f"Error: {e}")
    finally:
        await close_mongodb_connection()

if __name__ == "__main__":
    asyncio.run(main())
