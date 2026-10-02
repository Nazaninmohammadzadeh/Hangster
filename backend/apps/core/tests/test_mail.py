import io

from django.core.mail import EmailMessage

from apps.core.mail import ReadableConsoleEmailBackend

LINK = "http://localhost:3000/reset-password?uid=NTYzZGI2MWMtODFm&token=dfu5j6-37a16b8e3681b7"


def send(stream) -> str:
    message = EmailMessage(
        subject="Reset your password",
        body=f"Hi Naz 🦊 — open this link:\n\n{LINK}\n",
        from_email="no-reply@example.com",
        to=["naz@example.com"],
    )
    ReadableConsoleEmailBackend(stream=stream).send_messages([message])
    if isinstance(stream, io.StringIO):
        return stream.getvalue()
    return stream.buffer.getvalue().decode(stream.encoding)


def test_links_are_printed_verbatim_for_copy_paste():
    output = send(io.StringIO())

    assert LINK in output
    assert "=3D" not in output
    assert "Subject: Reset your password" in output
    assert "To: naz@example.com" in output


def test_unencodable_characters_do_not_crash_a_narrow_console():
    narrow_console = io.TextIOWrapper(io.BytesIO(), encoding="cp1256")

    output = send(narrow_console)

    assert LINK in output
    assert "Hi Naz ? " in output  # emoji replaced, request not failed
