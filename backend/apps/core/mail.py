"""Development-only email helpers."""

from django.core.mail.backends.console import EmailBackend as ConsoleEmailBackend


class ReadableConsoleEmailBackend(ConsoleEmailBackend):
    """
    Prints emails as plain text instead of raw MIME.

    Django's console backend shows the quoted-printable body, which mangles
    links (`uid=3D...` plus soft line breaks) so they can't be copied during
    manual tests. Characters the console can't display (e.g. emoji on a cp1256
    Windows console) are replaced instead of crashing the request.
    """

    def write_message(self, message):
        text = "\n".join(
            [
                f"Subject: {message.subject}",
                f"From: {message.from_email}",
                f"To: {', '.join(message.to)}",
                "",
                message.body.rstrip(),
                "-" * 79,
                "",
            ]
        )
        encoding = getattr(self.stream, "encoding", None) or "utf-8"
        self.stream.write(text.encode(encoding, errors="replace").decode(encoding))
