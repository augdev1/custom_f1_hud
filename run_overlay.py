"""
F1 24 Custom HUD - Ultra-light Interactive Widget Overlay
Size: 860x165 floating dashboard.
A Win32 region follows the visible Halo and its movable controls.
Press F8 or click Travar to lock into Race Mode (click-through).
"""

import os
import sys

# Guarantee stdout and stderr exist when running headless under pythonw on Windows
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w", encoding="utf-8")

import json
import struct
import time
import ctypes
from ctypes.wintypes import BOOL, DWORD, HWND, LPCWSTR, UINT
from threading import Thread
import webview

GWL_EXSTYLE = -20
WS_EX_TOPMOST = 0x00000008
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_NOACTIVATE = 0x08000000
VK_F8 = 0x77

HWND_TOPMOST = -1
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
SWP_FRAMECHANGED = 0x0020

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
dwmapi = ctypes.windll.dwmapi

user32.FindWindowW.argtypes = (LPCWSTR, LPCWSTR)
user32.FindWindowW.restype = HWND
user32.IsWindow.argtypes = (HWND,)
user32.IsWindow.restype = BOOL
user32.SetWindowPos.argtypes = (HWND, HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, UINT)
user32.SetWindowPos.restype = BOOL
user32.SetWindowRgn.argtypes = (HWND, ctypes.c_void_p, BOOL)
user32.SetWindowRgn.restype = ctypes.c_int
gdi32.ExtCreateRegion.argtypes = (ctypes.c_void_p, DWORD, ctypes.c_void_p)
gdi32.ExtCreateRegion.restype = ctypes.c_void_p
gdi32.DeleteObject.argtypes = (ctypes.c_void_p,)
gdi32.DeleteObject.restype = BOOL
user32.GetWindowThreadProcessId.argtypes = (HWND, ctypes.POINTER(DWORD))
user32.GetWindowThreadProcessId.restype = DWORD

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hud_position.json")

HUD_WIDTH = 1200
HUD_HEIGHT = 480

is_clickthrough_active = False
app_window = None


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


user32.GetClientRect.argtypes = (HWND, ctypes.POINTER(RECT))
user32.GetClientRect.restype = BOOL


class MARGINS(ctypes.Structure):
    _fields_ = [
        ("cxLeftWidth", ctypes.c_int),
        ("cxRightWidth", ctypes.c_int),
        ("cyTopHeight", ctypes.c_int),
        ("cyBottomHeight", ctypes.c_int),
    ]


def get_overlay_hwnd():
    if app_window:
        native = getattr(app_window, "native", None)
        if native and hasattr(native, "Handle"):
            try:
                return int(native.Handle.ToString())
            except Exception:
                pass
        try:
            h = getattr(app_window, "native_handle", None) or getattr(app_window, "hwnd", None)
            if h:
                return int(h)
        except Exception:
            pass
    hwnd = user32.FindWindowW(None, "F1 24 Live HUD Overlay")
    if hwnd:
        owner_pid = DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner_pid))
        if owner_pid.value == os.getpid():
            return hwnd
    return None


def configure_window_transparency(hwnd, clickthrough=False):
    """Apply DWM transparency and input mode without resetting the HUD region."""
    if not hwnd:
        return

    try:
        # 2. Extend the DWM frame across the client area
        margins = MARGINS(-1, -1, -1, -1)
        dwmapi.DwmExtendFrameIntoClientArea(hwnd, ctypes.byref(margins))
    except Exception:
        pass

    try:
        # 3. Window Extended Styles: TOPMOST + LAYERED + TOOLWINDOW + NOACTIVATE (+ TRANSPARENT when clickthrough)
        initial = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        flags = initial | WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        if clickthrough:
            flags |= WS_EX_TRANSPARENT
        else:
            flags &= ~WS_EX_TRANSPARENT

        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, flags)

        user32.SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0, 0, 0, 0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED
        )
    except Exception:
        pass


def load_saved_position(screen_w, screen_h):
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                x = data.get("x")
                y = data.get("y")
                saved_w = data.get("screen_w")
                saved_h = data.get("screen_h")
                # Só reaproveita a posição se a resolução do monitor for a mesma; em outro PC centraliza sozinho
                if x is not None and y is not None and saved_w == screen_w and saved_h == screen_h:
                    x = max(0, min(screen_w - HUD_WIDTH, int(x)))
                    y = max(0, min(screen_h - HUD_HEIGHT, int(y)))
                    return x, y
        except Exception:
            pass
    # Default: Centered at bottom over the Halo
    default_x = max(0, (screen_w - HUD_WIDTH) // 2)
    default_y = max(0, screen_h - HUD_HEIGHT - 35)
    return default_x, default_y


def save_position(x, y):
    try:
        screen_w = user32.GetSystemMetrics(0)
        screen_h = user32.GetSystemMetrics(1)
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump({"x": int(x), "y": int(y), "screen_w": int(screen_w), "screen_h": int(screen_h)}, f)
    except Exception:
        pass


def apply_hud_region(hwnd, width, height, strips):
    # The frameless window's client area and window region share an origin.
    client = RECT()
    if not (width > 0 and height > 0 and strips and len(strips) <= 12000
            and user32.GetClientRect(hwnd, ctypes.byref(client))):
        return False

    scale_x = client.right / width
    scale_y = client.bottom / height
    rectangles = []
    for x1, y1, x2, y2 in strips:
        if not (0 <= x1 < x2 <= width and 0 <= y1 < y2 <= height):
            return False
        left, right = round(x1 * scale_x), round(x2 * scale_x)
        top, bottom = round(y1 * scale_y), round(y2 * scale_y)
        if left < right and top < bottom:
            rectangles.append((left, top, right, bottom))
    if not rectangles:
        return False

    bounds = (
        min(rect[0] for rect in rectangles), min(rect[1] for rect in rectangles),
        max(rect[2] for rect in rectangles), max(rect[3] for rect in rectangles),
    )
    data = b"".join(struct.pack("<4i", *rect) for rect in rectangles)
    header = struct.pack("<4I4i", 32, 1, len(rectangles), len(data), *bounds)
    region = gdi32.ExtCreateRegion(None, len(header) + len(data), header + data)
    if not region:
        return False
    if not user32.SetWindowRgn(hwnd, region, True):
        gdi32.DeleteObject(region)
        return False
    # Windows owns the region after a successful SetWindowRgn.
    return True


class OverlayAPI:
    def set_hud_region(self, width, height, strips):
        hwnd = get_overlay_hwnd()
        return bool(hwnd and apply_hud_region(hwnd, width, height, strips))

    def set_clickthrough(self, enabled: bool):
        global is_clickthrough_active
        is_clickthrough_active = enabled
        hwnd = get_overlay_hwnd()
        if hwnd:
            configure_window_transparency(hwnd, clickthrough=enabled)
            if enabled:
                print("[HUD Overlay] MODO CORRIDA ATIVADO: HUD travada e cliques passam direto para o F1 24.")
            else:
                print("[HUD Overlay] MODO MOVER ATIVADO: Clique e arraste para posicionar a HUD onde quiser!")
            return True
        return False

    def close_hud(self):
        """Closes the overlay window cleanly and exits."""
        try:
            if app_window:
                app_window.destroy()
        except Exception:
            pass
        return True

    def center_hud(self):
        screen_w = user32.GetSystemMetrics(0)
        screen_h = user32.GetSystemMetrics(1)
        x = max(0, (screen_w - HUD_WIDTH) // 2)
        y = max(0, screen_h - HUD_HEIGHT - 35)
        if app_window:
            app_window.move(x, y)
            save_position(x, y)
            return {"x": x, "y": y}
        return None

    def save_current_pos(self):
        if app_window:
            try:
                save_position(app_window.x, app_window.y)
            except Exception:
                pass

    def move_hud(self, x: int, y: int):
        """Moves the floating HUD window directly via Win32 without stealing focus."""
        hwnd = get_overlay_hwnd()
        nx, ny = int(round(x)), int(round(y))
        if hwnd and user32.IsWindow(hwnd):
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                nx, ny, 0, 0,
                SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
            return True
        if app_window:
            try:
                app_window.move(nx, ny)
                return True
            except Exception:
                pass
        return False


def startup_transparency_worker(window):
    """Monitors window initialization and applies Win32 hardware transparency immediately once fully sized."""
    print("[HUD Overlay] Aguardando inicialização da janela para aplicar transparência...")
    for _ in range(60):
        time.sleep(0.1)
        hwnd = get_overlay_hwnd()
        if hwnd:
            rect = RECT()
            if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
                w = rect.right - rect.left
                # Pywebview WinForms starts at ~280px before expanding to HUD_WIDTH (896px).
                # Wait until window has expanded to prevent premature clipping!
                if w < 700:
                    continue

            native = getattr(window, "native", None)
            if native:
                try:
                    import clr
                    clr.AddReference('System.Drawing')
                    from System.Drawing import Color
                    if native.Controls.Count > 0:
                        ctrl = native.Controls[0]
                        if hasattr(ctrl, "DefaultBackgroundColor"):
                            ctrl.DefaultBackgroundColor = Color.Transparent
                except Exception:
                    pass
            configure_window_transparency(hwnd, clickthrough=is_clickthrough_active)
            print(f"[HUD Overlay] Transparência nativa DWM 32-bit aplicada com sucesso! HWND={hwnd}")
            break


def hotkey_listener(window):
    """Monitors F8 key globally to toggle between Move Mode and Race Mode (Click-through)."""
    last_state = False

    while True:
        time.sleep(0.08)
        key_down = bool(user32.GetAsyncKeyState(VK_F8) & 0x8000)
        if key_down and not last_state:
            try:
                window.evaluate_js("window.toggleLock && window.toggleLock()")
            except Exception:
                pass
        last_state = key_down


def position_tracker_worker(window):
    """Periodically saves position when moved."""
    last_pos = (None, None)
    while True:
        time.sleep(1.0)
        try:
            cur_pos = (window.x, window.y)
            if cur_pos != last_pos and cur_pos[0] is not None and cur_pos[1] is not None:
                last_pos = cur_pos
                save_position(cur_pos[0], cur_pos[1])
        except Exception:
            pass


def topmost_watchdog_worker():
    """Keep the independent HUD above other composited windows at 4 Hz."""
    while True:
        time.sleep(0.25)
        hwnd = get_overlay_hwnd()
        if hwnd and user32.IsWindow(hwnd):
            # Reassert z-order even if the extended style already says topmost.
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )


BACKEND_HOST = os.getenv("HUD_BACKEND_HOST", "127.0.0.1")
BACKEND_PORT = os.getenv("HUD_BACKEND_PORT", "8765")
UDP_PORT = int(os.getenv("F1_UDP_PORT", "20778"))
BACKEND_BASE_URL = os.getenv("HUD_BACKEND_URL", f"http://{BACKEND_HOST}:{BACKEND_PORT}")


def ensure_backend_running():
    """
    Verifies if the telemetry backend is running on BACKEND_BASE_URL.
    If not running, automatically spawns backend.server as a silent background process on Windows,
    binding both the configured UDP port and HTTP/WebSocket port locally.
    """
    import urllib.request
    health_url = f"{BACKEND_BASE_URL}/health"
    try:
        with urllib.request.urlopen(health_url, timeout=0.8) as r:
            if r.status == 200 and json.load(r).get("udp_port") == UDP_PORT:
                print(f"[HUD Overlay] Servidor backend de telemetria ativo em {BACKEND_BASE_URL} (UDP {UDP_PORT}).")
                return True
    except Exception:
        pass

    print(f"[HUD Overlay] Servidor backend de telemetria não detectado. Iniciando servidor local na porta {UDP_PORT} (UDP)...")
    try:
        import subprocess
        base_dir = os.path.dirname(os.path.abspath(__file__))
        
        # Prefer python.exe with CREATE_NO_WINDOW and log output redirection to avoid pythonw stdout crashes
        python_exe = sys.executable
        if "pythonw" in python_exe.lower():
            alt = python_exe.lower().replace("pythonw.exe", "python.exe")
            if os.path.exists(alt):
                python_exe = alt

        log_file = os.path.join(base_dir, "backend_server.log")
        f_log = open(log_file, "a", encoding="utf-8")

        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        subprocess.Popen(
            [python_exe, "-m", "backend.server"],
            cwd=base_dir,
            stdout=f_log,
            stderr=subprocess.STDOUT,
            creationflags=flags,
            env={**os.environ, "API_HOST": BACKEND_HOST, "API_PORT": BACKEND_PORT}
        )

        for _ in range(30):
            time.sleep(0.2)
            try:
                with urllib.request.urlopen(health_url, timeout=0.4) as r:
                    if r.status == 200 and json.load(r).get("udp_port") == UDP_PORT:
                        print(f"[HUD Overlay] Servidor backend iniciado com sucesso! Escutando UDP {UDP_PORT}.")
                        return True
            except Exception:
                pass
    except Exception as e:
        print(f"[HUD Overlay] Aviso ao iniciar backend: {e}")
    return False


def kill_previous_hud_instances():
    """Closes any previously running HUD overlay window to avoid stale instances."""
    try:
        hwnd = user32.FindWindowW(None, "F1 24 Live HUD Overlay")
        if hwnd and user32.IsWindow(hwnd):
            user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE
            time.sleep(0.2)
    except Exception:
        pass


def main():
    global app_window
    kill_previous_hud_instances()

    screen_w = user32.GetSystemMetrics(0)
    screen_h = user32.GetSystemMetrics(1)

    init_x, init_y = load_saved_position(screen_w, screen_h)

    print(f"[HUD Overlay] Iniciando HUD flutuante compacta ({HUD_WIDTH}x{HUD_HEIGHT}) em ({init_x}, {init_y})...")
    print("[HUD Overlay] DICA: Pressione F8 a qualquer momento para TRAVAR ou DESTRAVAR o movimento da HUD!")

    # Check / start backend server automatically
    if not ensure_backend_running():
        raise RuntimeError(f"Backend F1 indisponível em {BACKEND_BASE_URL}. Verifique as portas locais.")
    # Same local renderer as Studio; same-origin assets and WebSocket endpoint.
    overlay_url = f"{BACKEND_BASE_URL}/overlay"

    api = OverlayAPI()

    app_window = webview.create_window(
        title="F1 24 Live HUD Overlay",
        url=overlay_url,
        x=init_x,
        y=init_y,
        width=HUD_WIDTH,
        height=HUD_HEIGHT,
        frameless=True,
        on_top=True,
        resizable=False,
        easy_drag=True,
        transparent=True,
        background_color="#000000",
        js_api=api,
    )

    Thread(target=startup_transparency_worker, args=(app_window,), daemon=True).start()
    Thread(target=topmost_watchdog_worker, daemon=True).start()
    Thread(target=hotkey_listener, args=(app_window,), daemon=True).start()
    Thread(target=position_tracker_worker, args=(app_window,), daemon=True).start()
    webview.start(debug=False)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        import traceback
        err_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "overlay_error.log")
        try:
            with open(err_path, "w", encoding="utf-8") as ef:
                traceback.print_exc(file=ef)
        except Exception:
            pass
        try:
            user32.MessageBoxW(
                0,
                f"Falha ao iniciar o F1 24 Custom HUD:\n{exc}\n\nExecute 'instalar_no_pc.bat' para verificar as dependências.\nDetalhes salvos em: overlay_error.log",
                "F1 24 Custom HUD",
                0x00000010,
            )
        except Exception:
            raise
