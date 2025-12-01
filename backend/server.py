"""
Navrang Jewellers Management System - Main Application

REFACTORED VERSION 2.0
This is a hybrid approach during migration:
- Uses new modular architecture (app/config.py, app/database.py, app/models/, app/services/)
- Temporarily imports routes from server_old.py
- Next phase: Extract all 73 endpoints into app/routers/

For full refactoring plan, see REFACTORING_PLAN.md
"""

# Import everything from the old server to maintain compatibility
# This is a temporary bridge during the refactoring process
from server_old import *

# The app variable is already defined in server_old.py
# All routes are already registered

# Once all routers are extracted, this file will become:
# - Import config, database, services from app/
# - Import all routers from app/routers/
# - Register routers with app
# - Configure middleware and startup/shutdown events

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
