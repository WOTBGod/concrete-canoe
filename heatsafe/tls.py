"""Create a verified TLS context for public weather API requests."""

import os
import ssl
import sys
from pathlib import Path

MACOS_CA_BUNDLE = Path("/etc/ssl/cert.pem")


def weather_tls_context():
    """Add the macOS CA bundle when Python has no explicit CA configuration."""
    context = ssl.create_default_context()
    if (
        sys.platform == "darwin"
        and "SSL_CERT_FILE" not in os.environ
        and "SSL_CERT_DIR" not in os.environ
        and MACOS_CA_BUNDLE.is_file()
    ):
        context.load_verify_locations(cafile=str(MACOS_CA_BUNDLE))
    return context


if __name__ == "__main__":
    context = weather_tls_context()
    print(f"TLS hostname verification enabled: {context.check_hostname}")
