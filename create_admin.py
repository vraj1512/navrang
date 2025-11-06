#!/usr/bin/env python3
"""
Emergency Admin User Creator
Run this to create an admin account with bcrypt password
"""

import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext
import os
from dotenv import load_dotenv
import uuid
from datetime import datetime, timezone

# Load environment variables
load_dotenv()

# Get MongoDB connection
MONGO_URL = os.environ.get('MONGO_URL')
DB_NAME = os.environ.get('DB_NAME', 'navrang_jewellers')

if not MONGO_URL:
    print("❌ ERROR: MONGO_URL not found in environment variables!")
    print("Please set MONGO_URL in your .env file")
    exit(1)

# Password hashing with bcrypt
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

async def create_admin():
    """Create admin user with bcrypt password"""

    # Connect to MongoDB
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]

    print("🔌 Connected to MongoDB...")
    print(f"📊 Database: {DB_NAME}")

    # Check if admin exists
    existing_admin = await db.users.find_one({"role": "admin"})

    if existing_admin:
        print(f"\n⚠️  Admin user already exists: {existing_admin['username']}")
        print("\nDo you want to:")
        print("1. Delete all users and create new admin")
        print("2. Update existing admin password")
        print("3. Cancel")

        choice = input("\nEnter choice (1/2/3): ").strip()

        if choice == "1":
            # Delete all users
            result = await db.users.delete_many({})
            print(f"✅ Deleted {result.deleted_count} users")
        elif choice == "2":
            # Update existing admin
            username = existing_admin['username']
            password = input(f"\nEnter new password for '{username}': ").strip()

            if len(password) < 8:
                print("❌ Password must be at least 8 characters!")
                return

            password_hash = pwd_context.hash(password)

            await db.users.update_one(
                {"username": username},
                {"$set": {"password_hash": password_hash}}
            )

            print(f"\n✅ Updated password for user: {username}")
            print(f"👤 Username: {username}")
            print(f"🔑 Password: {password}")
            print("\n⚠️  SAVE THESE CREDENTIALS SECURELY!")

            client.close()
            return
        elif choice == "3":
            print("❌ Cancelled")
            client.close()
            return
        else:
            print("❌ Invalid choice")
            client.close()
            return

    # Create new admin user
    print("\n📝 Creating new admin user...")

    username = input("Enter admin username (default: admin): ").strip() or "admin"
    full_name = input("Enter full name (default: Administrator): ").strip() or "Administrator"
    password = input("Enter password (min 8 chars): ").strip()

    if len(password) < 8:
        print("❌ Password must be at least 8 characters!")
        client.close()
        return

    # Hash password with bcrypt
    password_hash = pwd_context.hash(password)

    # Create user object
    user = {
        "id": str(uuid.uuid4()),
        "username": username,
        "full_name": full_name,
        "role": "admin",
        "password_hash": password_hash,
        "allowed_modules": [],
        "requires_approval": False,
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    # Insert into database
    await db.users.insert_one(user)

    print("\n" + "=" * 60)
    print("✅ ADMIN USER CREATED SUCCESSFULLY!")
    print("=" * 60)
    print(f"👤 Username: {username}")
    print(f"🔑 Password: {password}")
    print(f"👔 Full Name: {full_name}")
    print(f"🎭 Role: admin")
    print("=" * 60)
    print("\n⚠️  SAVE THESE CREDENTIALS SECURELY!")
    print("⚠️  You can now log in at: https://nj.zexus.co")
    print("=" * 60)

    client.close()

if __name__ == "__main__":
    print("=" * 60)
    print("🔐 EMERGENCY ADMIN USER CREATOR")
    print("=" * 60)
    print("\nThis script will create an admin user with bcrypt password")
    print("for your Navrang Jewellers application.\n")

    asyncio.run(create_admin())
