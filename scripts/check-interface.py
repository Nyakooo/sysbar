#!/usr/bin/env python3
"""Compare the checked-in D-Bus contract with a live introspection document."""
import sys
import xml.etree.ElementTree as ET

INTERFACE = "io.github.Nyakooo.SysBar1"


def signatures(path):
    interface = ET.parse(path).getroot().find(f"interface[@name='{INTERFACE}']")
    if interface is None:
        raise ValueError(f"missing {INTERFACE} in {path}")
    return {
        (item.tag, item.attrib["name"]): [
            (arg.attrib["type"], arg.attrib.get("direction", "out"))
            for arg in item.findall("arg")
        ]
        for item in interface
        if item.tag in ("method", "signal")
    }


expected = signatures(sys.argv[1])
actual = signatures(sys.argv[2])
if expected != actual:
    raise SystemExit(f"D-Bus interface differs: expected {expected}, got {actual}")
