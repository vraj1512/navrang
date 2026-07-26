import importlib.util
import logging
import os
import socket
import unittest
from unittest import mock


MODULE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "navrang_print_bridge.py",
)
SPEC = importlib.util.spec_from_file_location("navrang_print_bridge", MODULE_PATH)
bridge_module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge_module)


def config(dry_run=False, transport="tcp"):
    return bridge_module.BridgeConfig(
        api_base="https://example.test/api",
        bridge_id="shop-imac-1",
        username="bridge-user",
        password="top-secret",
        printer_transport=transport,
        printer_host="192.0.2.10",
        printer_port=9100,
        printer_queue="TSC_TH340_Series",
        printer_name="TSC_TH340R",
        poll_seconds=2,
        socket_timeout_seconds=10,
        log_path="",
        dry_run=dry_run,
    )


class Response:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self.payload = payload or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise bridge_module.requests.HTTPError(str(self.status_code))

    def json(self):
        return self.payload


class PrintBridgeTests(unittest.TestCase):
    def test_usb_config_requires_only_the_cups_queue(self):
        environment = {
            "NAVRANG_API_BASE": "https://example.test/api",
            "NAVRANG_BRIDGE_ID": "shop-imac-1",
            "NAVRANG_BRIDGE_USERNAME": "bridge-user",
            "NAVRANG_BRIDGE_PASSWORD": "top-secret",
            "NAVRANG_PRINTER_TRANSPORT": "usb",
            "NAVRANG_PRINTER_QUEUE": "TSC_TH340_Series",
        }

        with mock.patch.dict(os.environ, environment, clear=True):
            loaded = bridge_module.BridgeConfig.from_env()

        self.assertEqual(loaded.printer_transport, "usb")
        self.assertEqual(loaded.printer_queue, "TSC_TH340_Series")
        self.assertIsNone(loaded.printer_host)
        self.assertIsNone(loaded.printer_port)
        self.assertEqual(loaded.printer_name, "TSC_TH340R")

    def test_usb_config_rejects_unsafe_cups_queue(self):
        environment = {
            "NAVRANG_BRIDGE_ID": "shop-imac-1",
            "NAVRANG_BRIDGE_USERNAME": "bridge-user",
            "NAVRANG_BRIDGE_PASSWORD": "top-secret",
            "NAVRANG_PRINTER_TRANSPORT": "usb",
            "NAVRANG_PRINTER_QUEUE": "TSC_TH340_Series; whoami",
        }

        with mock.patch.dict(os.environ, environment, clear=True):
            with self.assertRaisesRegex(ValueError, "unsafe characters"):
                bridge_module.BridgeConfig.from_env()

    def test_config_rejects_unknown_printer_transport(self):
        environment = {
            "NAVRANG_BRIDGE_ID": "shop-imac-1",
            "NAVRANG_BRIDGE_USERNAME": "bridge-user",
            "NAVRANG_BRIDGE_PASSWORD": "top-secret",
            "NAVRANG_PRINTER_TRANSPORT": "bluetooth",
        }

        with mock.patch.dict(os.environ, environment, clear=True):
            with self.assertRaisesRegex(ValueError, "must be tcp or usb"):
                bridge_module.BridgeConfig.from_env()

    def test_request_reauthenticates_once_after_401(self):
        session = mock.Mock()
        session.headers = {}
        session.request.side_effect = [Response(401), Response(200, {"job": None})]
        session.post.return_value = Response(200)
        bridge = bridge_module.PrintBridge(config(), session=session)

        response = bridge._request("GET", "/stock/print-queue/next")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(session.post.call_count, 1)
        self.assertEqual(session.request.call_count, 2)

    @mock.patch.object(bridge_module.socket, "create_connection")
    def test_send_to_printer_uses_sendall_once(self, create_connection):
        printer_socket = mock.MagicMock()
        create_connection.return_value.__enter__.return_value = printer_socket
        bridge = bridge_module.PrintBridge(config(), session=mock.Mock())

        byte_count = bridge.send_to_printer('SIZE 100 mm,36 mm\r\nPRINT 1\r\n')

        self.assertEqual(byte_count, 28)
        printer_socket.sendall.assert_called_once()
        create_connection.assert_called_once_with(("192.0.2.10", 9100), timeout=10)

    @mock.patch.object(bridge_module.socket, "create_connection")
    def test_send_to_printer_preserves_raw_bitmap_bytes(self, create_connection):
        # A logo BITMAP command embeds raw image bytes (any value 0-255) inside
        # the TSPL string via latin-1. utf-8 would re-encode bytes >= 0x80 into
        # two bytes each and corrupt the bitmap plus everything printed after it.
        printer_socket = mock.MagicMock()
        create_connection.return_value.__enter__.return_value = printer_socket
        bridge = bridge_module.PrintBridge(config(), session=mock.Mock())

        raw_bitmap_bytes = bytes(range(256))
        tspl = "BITMAP 0,0,32,8,0," + raw_bitmap_bytes.decode("latin-1") + "\nPRINT 1,1\n"

        byte_count = bridge.send_to_printer(tspl)

        sent_bytes = printer_socket.sendall.call_args[0][0]
        self.assertEqual(byte_count, len(sent_bytes))
        self.assertIn(raw_bitmap_bytes, sent_bytes)

    @mock.patch.object(bridge_module.socket, "create_connection")
    def test_sendall_failure_is_unknown_delivery(self, create_connection):
        printer_socket = mock.MagicMock()
        printer_socket.sendall.side_effect = socket.timeout("timed out")
        create_connection.return_value.__enter__.return_value = printer_socket
        bridge = bridge_module.PrintBridge(config(), session=mock.Mock())

        with self.assertRaises(bridge_module.PrinterDeliveryUnknown):
            bridge.send_to_printer("PRINT 1,1\n")

    def test_claim_uses_csrf_protected_post(self):
        bridge = bridge_module.PrintBridge(config(), session=mock.Mock())
        bridge._request = mock.Mock(return_value=Response(200, {"job": None}))

        self.assertIsNone(bridge.claim_next_job())

        bridge._request.assert_called_once_with(
            "POST",
            "/stock/print-queue/next",
            params={"printer": "TSC_TH340R", "bridge_id": "shop-imac-1"},
        )

    @mock.patch.object(bridge_module.subprocess, "run")
    def test_usb_transport_submits_raw_tspl_to_cups_queue(self, run):
        run.return_value = mock.Mock(returncode=0, stderr=b"")
        bridge = bridge_module.PrintBridge(config(transport="usb"), session=mock.Mock())

        byte_count = bridge.send_to_printer('SIZE 68 mm,26 mm\r\nPRINT 1,1\r\n')

        self.assertEqual(byte_count, 29)
        run.assert_called_once_with(
            ["lp", "-d", "TSC_TH340_Series", "-o", "raw", "-t", "Navrang RFID tag"],
            input=b'SIZE 68 mm,26 mm\r\nPRINT 1,1\r\n',
            stdout=bridge_module.subprocess.PIPE,
            stderr=bridge_module.subprocess.PIPE,
            timeout=10,
            check=False,
        )

    @mock.patch.object(bridge_module.subprocess, "run")
    def test_usb_cups_timeout_is_unknown_delivery(self, run):
        run.side_effect = bridge_module.subprocess.TimeoutExpired("lp", 10)
        bridge = bridge_module.PrintBridge(config(transport="usb"), session=mock.Mock())

        with self.assertRaises(bridge_module.PrinterDeliveryUnknown):
            bridge.send_to_printer("PRINT 1,1\n")

    @mock.patch.object(bridge_module.subprocess, "run")
    def test_usb_cups_rejection_is_failed_delivery(self, run):
        run.return_value = mock.Mock(returncode=1, stderr=b"queue is stopped\n")
        bridge = bridge_module.PrintBridge(config(transport="usb"), session=mock.Mock())

        with self.assertRaisesRegex(OSError, "queue is stopped"):
            bridge.send_to_printer("PRINT 1,1\n")

    def test_process_job_reports_sanitized_failure(self):
        bridge = bridge_module.PrintBridge(config(), session=mock.Mock())
        bridge.send_to_printer = mock.Mock(
            side_effect=socket.timeout("top-secret\nconnection timeout")
        )
        bridge.update_job = mock.Mock()

        result = bridge.process_job({"job_id": "job-1", "tag_number": 14001, "tspl": "x"})

        self.assertFalse(result)
        bridge.update_job.assert_called_once_with(
            "job-1", "failed", "[REDACTED] connection timeout"
        )

    def test_dry_run_authenticates_without_claiming_queue(self):
        bridge = bridge_module.PrintBridge(
            config(dry_run=True), logger=logging.getLogger("test-dry-run")
        )
        bridge.authenticate = mock.Mock()
        bridge.claim_next_job = mock.Mock()

        bridge.run_forever()

        bridge.authenticate.assert_called_once_with()
        bridge.claim_next_job.assert_not_called()


if __name__ == "__main__":
    unittest.main()
