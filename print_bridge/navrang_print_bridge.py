"""Navrang RFID print queue bridge for the shop iMac.

This process claims frozen TSPL jobs from the ERP, sends them to the printer by
raw TCP or a macOS USB/CUPS queue, and reports transport success or failure. It
never verifies an RFID encoding and never updates stock items directly.
"""

import logging
import os
import re
import socket
import subprocess
import time
from pathlib import Path
from urllib.parse import urlparse

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

import requests


DEFAULT_API_BASE = "https://api.nj.zexus.co/api"
HTTP_TIMEOUT_SECONDS = 15.0
STATUS_UPDATE_ATTEMPTS = 3
MAX_ERROR_LENGTH = 500
SUPPORTED_PRINTER_TRANSPORTS = {"tcp", "usb"}
SAFE_CUPS_QUEUE = re.compile(r"^[A-Za-z0-9_.-]+$")


class PrinterDeliveryUnknown(OSError):
    """Transport timed out, so delivery to the printer cannot be proven."""


def _required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise ValueError(f"Required environment variable is missing: {name}")
    return value


def _positive_number(name, default, number_type=float):
    raw_value = os.environ.get(name, str(default)).strip()
    try:
        value = number_type(raw_value)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number") from exc
    if value <= 0:
        raise ValueError(f"{name} must be greater than zero")
    return value


def _boolean_env(name, default=False):
    raw_value = os.environ.get(name)
    if raw_value is None:
        return default
    normalized = raw_value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name} must be true or false")


class BridgeConfig:
    """Validated bridge configuration loaded from environment variables."""

    def __init__(
        self,
        api_base,
        bridge_id,
        username,
        password,
        printer_transport,
        printer_host,
        printer_port,
        printer_queue,
        printer_name,
        poll_seconds,
        socket_timeout_seconds,
        log_path,
        dry_run,
    ):
        self.api_base = api_base.rstrip("/")
        self.bridge_id = bridge_id
        self.username = username
        self.password = password
        self.printer_transport = printer_transport
        self.printer_host = printer_host
        self.printer_port = printer_port
        self.printer_queue = printer_queue
        self.printer_name = printer_name
        self.poll_seconds = poll_seconds
        self.socket_timeout_seconds = socket_timeout_seconds
        self.log_path = log_path
        self.dry_run = dry_run

    @classmethod
    def from_env(cls):
        api_base = os.environ.get("NAVRANG_API_BASE", DEFAULT_API_BASE).strip()
        if not api_base.startswith(("https://", "http://")):
            raise ValueError("NAVRANG_API_BASE must start with http:// or https://")
        parsed_api_base = urlparse(api_base)
        if parsed_api_base.scheme != "https" and parsed_api_base.hostname not in {
            "localhost",
            "127.0.0.1",
            "::1",
        }:
            raise ValueError("NAVRANG_API_BASE must use HTTPS outside localhost")
        authority = api_base.split("://", 1)[1].split("/", 1)[0]
        if "@" in authority:
            raise ValueError("NAVRANG_API_BASE must not contain credentials")

        printer_transport = os.environ.get(
            "NAVRANG_PRINTER_TRANSPORT", "tcp"
        ).strip().lower()
        if printer_transport not in SUPPORTED_PRINTER_TRANSPORTS:
            raise ValueError("NAVRANG_PRINTER_TRANSPORT must be tcp or usb")

        printer_host = None
        printer_port = None
        printer_queue = None
        if printer_transport == "tcp":
            printer_host = _required_env("NAVRANG_PRINTER_HOST")
            printer_port = _positive_number("NAVRANG_PRINTER_PORT", 9100, int)
            if printer_port > 65535:
                raise ValueError("NAVRANG_PRINTER_PORT must be at most 65535")
        else:
            printer_queue = _required_env("NAVRANG_PRINTER_QUEUE")
            if not SAFE_CUPS_QUEUE.fullmatch(printer_queue):
                raise ValueError("NAVRANG_PRINTER_QUEUE contains unsafe characters")

        return cls(
            api_base=api_base,
            bridge_id=_required_env("NAVRANG_BRIDGE_ID"),
            username=_required_env("NAVRANG_BRIDGE_USERNAME"),
            password=_required_env("NAVRANG_BRIDGE_PASSWORD"),
            printer_transport=printer_transport,
            printer_host=printer_host,
            printer_port=printer_port,
            printer_queue=printer_queue,
            printer_name=os.environ.get(
                "NAVRANG_PRINTER_NAME", "TSC_TH340R"
            ).strip()
            or "TSC_TH340R",
            poll_seconds=_positive_number("NAVRANG_POLL_SECONDS", 2),
            socket_timeout_seconds=_positive_number(
                "NAVRANG_SOCKET_TIMEOUT_SECONDS", 10
            ),
            log_path=os.environ.get("NAVRANG_LOG_PATH", "").strip(),
            dry_run=_boolean_env("NAVRANG_DRY_RUN"),
        )


def configure_logging(log_path):
    handlers = [logging.StreamHandler()]
    if log_path:
        parent = os.path.dirname(os.path.abspath(log_path))
        os.makedirs(parent, exist_ok=True)
        handlers.append(logging.FileHandler(log_path, encoding="utf-8"))
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=handlers,
        force=True,
    )


def sanitize_error(error, secrets=()):
    """Return a bounded, single-line error safe for API storage and logs."""
    message = str(error).replace("\r", " ").replace("\n", " ")
    for secret in secrets:
        if secret:
            message = message.replace(str(secret), "[REDACTED]")
    return message[:MAX_ERROR_LENGTH] or error.__class__.__name__


class PrintBridge:
    def __init__(self, config, session=None, logger=None):
        self.config = config
        self.session = session or requests.Session()
        self.logger = logger or logging.getLogger("navrang_print_bridge")
        self.session.headers.update(
            {
                "Accept": "application/json",
                "User-Agent": f"navrang-print-bridge/{config.bridge_id}",
                "X-Requested-With": "XMLHttpRequest",
            }
        )

    def _safe_error(self, error):
        return sanitize_error(
            error,
            (
                self.config.password,
                self.config.username,
            ),
        )

    def authenticate(self):
        response = self.session.post(
            f"{self.config.api_base}/auth/login",
            json={
                "username": self.config.username,
                "password": self.config.password,
                "remember_me": True,
            },
            timeout=HTTP_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        self.logger.info("Authenticated bridge_id=%s", self.config.bridge_id)

    def _request(self, method, path, **kwargs):
        response = self.session.request(
            method,
            f"{self.config.api_base}{path}",
            timeout=HTTP_TIMEOUT_SECONDS,
            **kwargs,
        )
        if response.status_code == 401:
            self.logger.warning("Session expired; reauthenticating")
            self.authenticate()
            response = self.session.request(
                method,
                f"{self.config.api_base}{path}",
                timeout=HTTP_TIMEOUT_SECONDS,
                **kwargs,
            )
        response.raise_for_status()
        return response

    def claim_next_job(self):
        response = self._request(
            "POST",
            "/stock/print-queue/next",
            params={
                "printer": self.config.printer_name,
                "bridge_id": self.config.bridge_id,
            },
        )
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError("Print queue response must be a JSON object")
        return payload.get("job")

    def send_to_printer(self, tspl):
        if not isinstance(tspl, str) or not tspl.strip():
            raise ValueError("Print job contains empty or invalid TSPL")
        # latin-1 maps every code point 0-255 to exactly one byte, so raw
        # bitmap bytes (e.g. the NJ logo) smuggled into the TSPL string
        # round-trip unchanged. utf-8 would re-encode any byte >= 0x80 into
        # multiple bytes and corrupt the bitmap and everything printed after it.
        data = tspl.encode("latin-1")
        if self.config.printer_transport == "usb":
            try:
                result = subprocess.run(
                    [
                        "lp",
                        "-d",
                        self.config.printer_queue,
                        "-o",
                        "raw",
                        "-t",
                        "Navrang RFID tag",
                    ],
                    input=data,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=self.config.socket_timeout_seconds,
                    check=False,
                )
            except subprocess.TimeoutExpired as exc:
                raise PrinterDeliveryUnknown("CUPS submission timed out") from exc
            if result.returncode != 0:
                detail = result.stderr.decode("utf-8", errors="replace").strip()
                raise OSError(detail or f"CUPS submission failed ({result.returncode})")
            return len(data)

        with socket.create_connection(
            (self.config.printer_host, self.config.printer_port),
            timeout=self.config.socket_timeout_seconds,
        ) as printer_socket:
            printer_socket.settimeout(self.config.socket_timeout_seconds)
            try:
                printer_socket.sendall(data)
            except OSError as exc:
                raise PrinterDeliveryUnknown(str(exc)) from exc
        return len(data)

    def update_job(self, job_id, status, error=None):
        if status not in {"printed", "failed", "unknown"}:
            raise ValueError("Job status must be printed, failed, or unknown")
        payload = {"status": status, "error": error}
        last_error = None
        for attempt in range(1, STATUS_UPDATE_ATTEMPTS + 1):
            try:
                self._request(
                    "PATCH",
                    f"/stock/print-queue/{job_id}",
                    json=payload,
                )
                return
            except (requests.RequestException, ValueError) as exc:
                last_error = exc
                if attempt < STATUS_UPDATE_ATTEMPTS:
                    time.sleep(attempt)
        raise last_error

    def process_job(self, job):
        if not isinstance(job, dict):
            raise ValueError("Claimed print job must be a JSON object")
        job_id = str(job.get("job_id") or job.get("id") or "").strip()
        if not job_id:
            raise ValueError("Claimed print job has no job_id")

        tag_number = job.get("tag_number", "unknown")
        try:
            byte_count = self.send_to_printer(job.get("tspl"))
        except Exception as exc:
            error = self._safe_error(exc)
            status = "unknown" if isinstance(exc, PrinterDeliveryUnknown) else "failed"
            self.logger.error(
                "Printer send did not complete job_id=%s tag_number=%s status=%s error=%s",
                job_id,
                tag_number,
                status,
                error,
            )
            try:
                self.update_job(job_id, status, error)
            except Exception as update_exc:
                self.logger.critical(
                    "Could not report failed job_id=%s error=%s",
                    job_id,
                    self._safe_error(update_exc),
                )
            return False

        try:
            self.update_job(job_id, "printed")
        except Exception as exc:
            self.logger.critical(
                "Printer received bytes but status update failed job_id=%s "
                "tag_number=%s bytes=%s error=%s; do not reprint automatically",
                job_id,
                tag_number,
                byte_count,
                self._safe_error(exc),
            )
            return False

        self.logger.info(
            "Printer received bytes job_id=%s tag_number=%s bytes=%s",
            job_id,
            tag_number,
            byte_count,
        )
        return True

    def run_forever(self):
        auth_failures = 0
        while True:
            try:
                self.authenticate()
                break
            except KeyboardInterrupt:
                self.logger.info("Bridge stopped")
                return
            except requests.RequestException as exc:
                auth_failures += 1
                delay = min(60.0, self.config.poll_seconds * (2 ** min(auth_failures, 5)))
                self.logger.error(
                    "Bridge authentication failed error=%s retry_seconds=%s",
                    self._safe_error(exc),
                    delay,
                )
                time.sleep(delay)
        if self.config.dry_run:
            self.logger.warning(
                "Dry run active: authentication succeeded; queue polling and "
                "printer writes are disabled"
            )
            return

        failure_count = 0
        while True:
            try:
                job = self.claim_next_job()
                failure_count = 0
                if job is not None:
                    self.process_job(job)
                    continue
                time.sleep(self.config.poll_seconds)
            except KeyboardInterrupt:
                self.logger.info("Bridge stopped")
                return
            except Exception as exc:
                failure_count += 1
                delay = min(60.0, self.config.poll_seconds * (2 ** min(failure_count, 5)))
                self.logger.error(
                    "Bridge loop error=%s retry_seconds=%s",
                    self._safe_error(exc),
                    delay,
                )
                time.sleep(delay)


def main():
    try:
        config = BridgeConfig.from_env()
        configure_logging(config.log_path)
        PrintBridge(config).run_forever()
    except (ValueError, OSError, requests.RequestException) as exc:
        logging.basicConfig(level=logging.ERROR)
        logging.error("Bridge startup failed: %s", sanitize_error(exc))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
