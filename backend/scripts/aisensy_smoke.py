"""Send one real AiSensy payment-link message. Usage:

    cd backend && ../.venv311/bin/python scripts/aisensy_smoke.py 9876543210

Requires AISENSY_ENABLED=true and AISENSY_API_KEY in backend/.env.
Prints the result and exits non-zero on failure.
"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.services.aisensy_service import AiSensyError, send_payment_link  # noqa: E402


async def main(phone: str) -> int:
    try:
        result = await send_payment_link(
            destination=phone,
            user_name="Smoke Test",
            invoice_number="SMOKE-1",
            amount=1,
            public_url="https://nj.zexus.co/",
        )
    except AiSensyError as exc:
        print(f"FAILED ({exc.status_code}): {exc}")
        return 1
    print(f"OK: {result}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        raise SystemExit(2)
    raise SystemExit(asyncio.run(main(sys.argv[1])))
