#!/usr/bin/env python3
"""Native GTK3 + WebKit2 4.1 window for Study Infra Notes (no Chrome needed)."""
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:18766/"
    GLib.set_prgname("one-note")
    GLib.set_application_name("One Note")
    win = Gtk.Window(title="One Note")
    win.set_default_size(1380, 880)
    win.set_wmclass("one-note", "one-note")
    win.set_icon_name("one-note")
    win.connect("destroy", Gtk.main_quit)

    view = WebKit2.WebView()
    settings = view.get_settings()
    settings.set_enable_smooth_scrolling(True)
    settings.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
    settings.set_enable_write_console_messages_to_stdout(False)
    view.load_uri(url)
    win.add(view)
    win.show_all()
    Gtk.main()


if __name__ == "__main__":
    main()
