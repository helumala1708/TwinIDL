"""Is a fullscreen app, game or presentation in front? Only sizes and Windows' own state are read: never a title, a name or any content."""
import ctypes
import os
import sys
from ctypes import wintypes


def foreground():
    out = dict(fullscreen=False, presenting=False)
    if sys.platform != 'win32':
        return out
    try:
        st = ctypes.c_int(0)
        if ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(st)) == 0:
            out['presenting'] = st.value == 4
            out['fullscreen'] = st.value == 3
        u = ctypes.windll.user32
        u.GetForegroundWindow.restype = wintypes.HWND
        w = u.GetForegroundWindow()
        if not w or w in (u.GetDesktopWindow(), u.GetShellWindow()):
            return out
        pid = wintypes.DWORD()
        u.GetWindowThreadProcessId(w, ctypes.byref(pid))
        if pid.value in (os.getpid(), os.getppid()):
            return out
        cls = ctypes.create_unicode_buffer(64)
        u.GetClassNameW(w, cls, 64)
        if cls.value in ('WorkerW', 'Progman'):          # the desktop itself
            return out

        class MI(ctypes.Structure):
            _fields_ = [('size', wintypes.DWORD), ('mon', wintypes.RECT), ('work', wintypes.RECT), ('flags', wintypes.DWORD)]
        r, m = wintypes.RECT(), MI()
        m.size = ctypes.sizeof(MI)
        u.MonitorFromWindow.restype = wintypes.HMONITOR
        if u.GetWindowRect(w, ctypes.byref(r)) and u.GetMonitorInfoW(u.MonitorFromWindow(w, 2), ctypes.byref(m)):
            out['fullscreen'] = out['fullscreen'] or (r.left <= m.mon.left and r.top <= m.mon.top and r.right >= m.mon.right and r.bottom >= m.mon.bottom and not u.IsZoomed(w))
    except (OSError, AttributeError):
        pass
    return out


# ------------------------------------------------------------------ DPAPI: only this Windows user on this computer can open what is sealed
class _Blob(ctypes.Structure):
    _fields_ = [('n', wintypes.DWORD), ('p', ctypes.POINTER(ctypes.c_char))]


def _dpapi(fn, data):
    if sys.platform != 'win32':
        raise OSError('not available')
    i, o = _Blob(len(data), ctypes.cast(ctypes.create_string_buffer(data, len(data)), ctypes.POINTER(ctypes.c_char))), _Blob()
    if not getattr(ctypes.windll.crypt32, fn)(ctypes.byref(i), None, None, None, None, 1, ctypes.byref(o)):
        raise OSError('could not be ' + ('sealed' if fn == 'CryptProtectData' else 'opened'))
    try:
        return ctypes.string_at(o.p, o.n)
    finally:
        ctypes.windll.kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        ctypes.windll.kernel32.LocalFree(ctypes.cast(o.p, ctypes.c_void_p))


def seal(b):
    return _dpapi('CryptProtectData', b)


def unseal(b):
    return _dpapi('CryptUnprotectData', b)
