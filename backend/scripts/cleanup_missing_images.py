"""
Utility script to identify and optionally remove references to non-existent images from orders.

Usage:
    python backend/scripts/cleanup_missing_images.py --dry-run  # Just report
    python backend/scripts/cleanup_missing_images.py --fix      # Actually clean up
"""
import asyncio
import argparse
import os
import sys

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import database
from app.services.r2_service import get_r2_client
from botocore.exceptions import ClientError


async def check_image_exists(client, bucket, image_key):
    """Check if an image exists in R2."""
    try:
        client.head_object(Bucket=bucket, Key=image_key)
        return True
    except ClientError as e:
        if e.response.get('Error', {}).get('Code') == '404':
            return False
        raise


async def main(dry_run=True):
    """Find and optionally remove orphaned image references."""
    await database.connect_to_database()
    
    client = get_r2_client()
    bucket = os.environ.get('R2_BUCKET_NAME')
    
    print("🔍 Scanning orders for image references...")
    
    orders = await database.db.orders.find({"deleted_at": None}).to_list(length=10000)
    
    missing_images = []
    orders_affected = []
    
    for order in orders:
        order_has_missing = False
        for item in order.get('items', []):
            design_images = item.get('design_images', [])
            for img_url in design_images:
                # Extract key from URL like /api/images/filename.jpg
                if img_url.startswith('/api/images/'):
                    image_key = img_url.replace('/api/images/', '')
                    exists = await check_image_exists(client, bucket, image_key)
                    
                    if not exists:
                        missing_images.append({
                            'order_number': order.get('order_number'),
                            'order_id': order['id'],
                            'image_key': image_key,
                            'image_url': img_url
                        })
                        order_has_missing = True
                        print(f"❌ Missing: {image_key} (Order: {order.get('order_number')})")
        
        if order_has_missing:
            orders_affected.append(order)
    
    print(f"\n📊 Summary:")
    print(f"   Total orders scanned: {len(orders)}")
    print(f"   Orders with missing images: {len(orders_affected)}")
    print(f"   Total missing images: {len(missing_images)}")
    
    if missing_images and not dry_run:
        print("\n🔧 Cleaning up orphaned references...")
        
        for order in orders_affected:
            updated_items = []
            for item in order.get('items', []):
                design_images = item.get('design_images', [])
                # Keep only images that exist
                valid_images = []
                for img_url in design_images:
                    if img_url.startswith('/api/images/'):
                        image_key = img_url.replace('/api/images/', '')
                        exists = await check_image_exists(client, bucket, image_key)
                        if exists:
                            valid_images.append(img_url)
                
                item['design_images'] = valid_images
                updated_items.append(item)
            
            # Update order
            await database.db.orders.update_one(
                {"id": order['id']},
                {"$set": {"items": updated_items}}
            )
            print(f"✅ Cleaned order {order.get('order_number')}")
        
        print(f"\n✅ Cleanup complete!")
    elif missing_images:
        print("\n💡 Run with --fix flag to remove orphaned references")
    else:
        print("\n✅ No orphaned image references found!")
    
    await database.close_database_connection()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description='Clean up orphaned image references')
    parser.add_argument('--fix', action='store_true', help='Actually remove orphaned references')
    parser.add_argument('--dry-run', action='store_true', default=True, help='Just report (default)')
    
    args = parser.parse_args()
    
    asyncio.run(main(dry_run=not args.fix))
