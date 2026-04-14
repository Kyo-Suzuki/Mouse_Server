import os
import sys
import ctypes

# DPI設定の衝突(アクセス拒否)を避けるための設定
# QtがDPI設定を試みる前に環境変数をセットし、ログ出力を抑制する
os.environ["QT_ENABLE_HIGHDPI_SCALING"] = "1"
os.environ["QT_LOGGING_RULES"] = "qt.qpa.window=false"

try:
    # Windows APIでDPI意識を先に固定してしまうことでQt側のエラーを回避
    ctypes.windll.shcore.SetProcessDpiAwareness(1) # 1 = PROCESS_SYSTEM_DPI_AWARE
except Exception:
    pass

import logging
from flask import Flask, render_template, request, jsonify, make_response, send_from_directory
from flask_socketio import SocketIO, emit
import pyautogui
import pyperclip
from ctypes import wintypes
import time
import pythoncom
import wmi
import threading
import json
import socket
import subprocess

# PySide6 components
from PySide6.QtWidgets import (QApplication, QMainWindow, QTextEdit, QVBoxLayout, 
                             QWidget, QLabel, QSystemTrayIcon, QMenu, QHBoxLayout)
from PySide6.QtCore import Qt, Signal, QObject, Slot
from PySide6.QtGui import QIcon, QAction, QPixmap, QColor, QFont

# ==========================================
# 設定
# ==========================================
def resource_path(relative_path):
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath("."), relative_path)

def load_version():
    try:
        with open(resource_path('version.json'), 'r') as f:
            return json.load(f).get('version', '0.0.0')
    except Exception:
        return "0.0.0"

VERSION = load_version()
PORT = 5000
SCROLL_MULTIPLIER = 3
SCROLL_CLAMP_MAX = 60

# ==========================================
# Flask/SocketIO Setup
# ==========================================
app = Flask(__name__, 
            template_folder=resource_path('templates'), 
            static_folder=resource_path('static'))
app.config['SECRET_KEY'] = 'secret!'

socketio = SocketIO(app, 
                    async_mode='threading', 
                    cors_allowed_origins='*',
                    transports=['websocket', 'polling'],
                    ping_timeout=20,
                    ping_interval=25,
                    max_http_buffer_size=100000000)

import werkzeug.serving
werkzeug.serving.WSGIRequestHandler.log_error = lambda *args, **kwargs: None
logging.getLogger('werkzeug').setLevel(logging.CRITICAL)

# --- Windows API ---
PUL = ctypes.POINTER(ctypes.c_ulong)
class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", ctypes.c_ushort), ("wScan", ctypes.c_ushort), ("dwFlags", ctypes.c_ulong), ("time", ctypes.c_ulong), ("dwExtraInfo", PUL)]
class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg", ctypes.c_ulong), ("wParamL", ctypes.c_ushort), ("wParamH", ctypes.c_ushort)]
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", ctypes.c_long), ("dy", ctypes.c_long), ("mouseData", ctypes.c_ulong), ("dwFlags", ctypes.c_ulong), ("time", ctypes.c_ulong), ("dwExtraInfo", PUL)]
class INPUT_I(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT), ("hi", HARDWAREINPUT)]
class INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_ulong), ("ii", INPUT_I)]

INPUT_MOUSE = 0
MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800

def fast_move_relative(dx, dy):
    extra = ctypes.c_ulong(0)
    ii_ = INPUT_I()
    ii_.mi = MOUSEINPUT(dx, dy, 0, MOUSEEVENTF_MOVE, 0, ctypes.pointer(extra))
    x = INPUT(INPUT_MOUSE, ii_)
    ctypes.windll.user32.SendInput(1, ctypes.pointer(x), ctypes.sizeof(x))

# --- Monitor Detection (0.9.1-2 Logic) ---
def get_monitor_count():
    """WMI (root/wmi) を使用してモニター数を取得する"""
    try:
        pythoncom.CoInitialize()
        c = wmi.WMI(namespace="root\\wmi")
        return len(c.WmiMonitorDescriptorMethods())
    except Exception as e:
        print(f" [!] Monitor check error: {e}")
        return 1
    finally:
        pythoncom.CoUninitialize()

# --- Global State ---
connected_clients = 0
cached_monitor_count = get_monitor_count()

# --- Signal Bridge ---
class ServerSignals(QObject):
    log_msg = Signal(str)
    status_update = Signal(dict)

signals = None

# --- Standard Output Redirector ---
class StreamRedirector:
    def __init__(self, signal_emitter):
        self.signal_emitter = signal_emitter
    def write(self, text):
        try:
            if isinstance(text, bytes):
                text = text.decode('utf-8', errors='replace')
            msg = str(text).strip()
            if msg and self.signal_emitter:
                self.signal_emitter.emit(msg)
        except: pass
    def flush(self): pass

# --- Monitor Watcher (0.9.1-2 Logic) ---
def monitor_watcher_thread():
    pythoncom.CoInitialize()
    try:
        c = wmi.WMI(namespace="root\\wmi")
        creation_watcher = c.watch_for(notification_type="Creation", wmi_class="WmiMonitorDescriptorMethods")
        deletion_watcher = c.watch_for(notification_type="Deletion", wmi_class="WmiMonitorDescriptorMethods")
        print(" [+] Monitor watcher started (WMI event-driven)")
        while True:
            try:
                creation_watcher(timeout_ms=1000)
            except wmi.x_wmi_timed_out:
                try:
                    deletion_watcher(timeout_ms=100)
                except wmi.x_wmi_timed_out:
                    continue
            
            global cached_monitor_count
            cached_monitor_count = get_monitor_count()
            print(f" [!] Monitor change detected: {cached_monitor_count}")
            if signals:
                status_data = {'clients': connected_clients, 'monitors': cached_monitor_count}
                signals.status_update.emit(status_data)
            socketio.emit('server_status', {'clients': connected_clients, 'monitors': cached_monitor_count})
    except Exception as e:
        print(f" [!] Watcher thread error: {e}")
    finally:
        pythoncom.CoUninitialize()

# --- Flask Server Exec Function ---
def run_flask_server():
    try:
        # 豪華な起動画面をGUIコンソールとターミナルの両方に出力
        hostname = socket.gethostname()
        try:
            local_ip = socket.gethostbyname(hostname)
        except:
            local_ip = "127.0.0.1"

        print("\033[96m" + "="*70)
        print("\033[94m", end="")
        print(r"""
 ███╗   ███╗ ██████╗ ██╗   ██╗███████╗███████╗    ███████╗███████╗██████╗ ██╗   ██╗███████╗██████╗ 
 ████╗ ████║██╔═══██╗██║   ██║██╔════╝██╔════╝    ██╔════╝██╔════╝██╔══██╗██║   ██║██╔════╝██╔══██╗
 ██╔████╔██║██║   ██║██║   ██║███████╗█████╗      ███████╗█████╗  ██████╔╝██║   ██║█████╗  ██████╔╝
 ██║╚██╔╝██║██║   ██║██║   ██║╚════██║██╔══╝      ╚════██║██╔══╝  ██╔══██╗╚██╗ ██╔╝██╔══╝  ██╔══██╗
 ██║ ╚═╝ ██║╚██████╔╝╚██████╔╝███████║███████╗    ███████║███████╗██║  ██║ ╚████╔╝ ███████╗██║  ██║
 ╚═╝     ╚═╝ ╚═════╝  ╚═════╝ ╚══════╝╚══════╝    ╚══════╝╚══════╝╚═╝  ╚═╝  ╚═══╝  ╚══════╝╚═╝  ╚═╝""")
        print("\033[96m                  >> HIGH-PERFORMANCE PWA MOUSE SERVER <<\033[0m")
        print("\033[96m" + "="*70)
        print(f"\033[93m  【バージョン】    \033[97mv{VERSION}")
        print(f"\033[93m  【サーバー状態】  \033[92mオンライン (超低遅延モード)")
        print(f"\033[93m  【PCホスト名】    \033[97m{hostname}.local")
        print(f"\033[93m  【ローカルIP】    \033[97m{local_ip}")
        print(f"\033[93m  【ポート番号】    \033[97m{PORT}")
        print("\033[96m" + "-"*70)
        print(f"\033[95m  【接続用URL】     \033[94m\033[4mhttps://{hostname}.local:{PORT}\033[0m")
        print("\033[96m" + "-"*70)
        print("\033[91m  【重要】 システム画面やインストーラーを操作するには、")
        print("         VSCodeやターミナルを「管理者として実行」してください。")
        print("\033[96m" + "="*70 + "\033[0m")

        cert = resource_path('cert.pem')
        key = resource_path('key.pem')
        if not os.path.exists(cert) or not os.path.exists(key):
            print(f"[!] SSL Files Missing: {cert}")
            return
        socketio.run(app, host='0.0.0.0', port=PORT, log_output=False, 
                     allow_unsafe_werkzeug=True,
                     ssl_context=(cert, key))
    except Exception as e:
        print(f"[!] Flask Server Error: {e}")

# --- Flask Routes & SocketIO ---
@app.route('/')
def index(): return render_template('index.html', version=VERSION)

@app.route('/api/status')
def status():
    return jsonify({'clients': connected_clients, 'monitors': cached_monitor_count, 'version': VERSION})

@app.route('/api/modules')
def list_modules():
    modules_dir = os.path.join(app.static_folder, 'modules')
    if not os.path.exists(modules_dir): return jsonify([])
    return jsonify([f for f in os.listdir(modules_dir) if f.endswith('.js')])

@app.route('/sw.js')
def serve_sw():
    response = make_response(render_template('sw.js', version=VERSION))
    response.headers['Content-Type'] = 'application/javascript'
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    return response

@app.route('/manifest.json')
def serve_manifest():
    return send_from_directory('static', 'manifest.json', mimetype='application/json')

@app.route('/static/<path:path>')
def serve_static(path): return send_from_directory('static', path)

@socketio.on('connect')
def handle_connect():
    global connected_clients
    connected_clients += 1
    print(f" [+] Connected: {request.remote_addr} | Total: {connected_clients}")
    status_data = {'clients': connected_clients, 'monitors': cached_monitor_count}
    if signals: signals.status_update.emit(status_data)
    emit('server_status', status_data, broadcast=True)

@socketio.on('disconnect')
def handle_disconnect():
    global connected_clients
    connected_clients = max(0, connected_clients - 1)
    print(f" [-] Disconnected | Total: {connected_clients}")
    status_data = {'clients': connected_clients, 'monitors': cached_monitor_count}
    if signals: signals.status_update.emit(status_data)
    emit('server_status', status_data, broadcast=True)

@socketio.on('move')
def handle_move(data):
    try:
        dx, dy = int(data.get('dx', 0)), int(data.get('dy', 0))
        if dx != 0 or dy != 0: fast_move_relative(dx, dy)
    except: pass

@socketio.on('mouse_down')
def handle_mouse_down(data):
    try:
        button = data.get('button', 'left')
        flag = MOUSEEVENTF_LEFTDOWN if button == 'left' else MOUSEEVENTF_RIGHTDOWN
        ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
        print(f"MouseDown: {button}")
    except: pass

@socketio.on('mouse_up')
def handle_mouse_up(data):
    try:
        button = data.get('button', 'left')
        flag = MOUSEEVENTF_LEFTUP if button == 'left' else MOUSEEVENTF_RIGHTUP
        ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
        print(f"MouseUp: {button}")
    except: pass

@socketio.on('click')
def handle_click(data):
    try:
        button = data.get('button', 'left')
        double = data.get('double', False)
        flags = {
            'left': (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
            'right': (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
            'middle': (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP)
        }.get(button, (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP))
        
        ctypes.windll.user32.mouse_event(flags[0], 0, 0, 0, 0)
        ctypes.windll.user32.mouse_event(flags[1], 0, 0, 0, 0)
        if double:
            time.sleep(0.01)
            ctypes.windll.user32.mouse_event(flags[0], 0, 0, 0, 0)
            ctypes.windll.user32.mouse_event(flags[1], 0, 0, 0, 0)
        print(f"Click: {button}")
    except Exception as e:
        print(f"Click Error: {e}")

@socketio.on('scroll')
def handle_scroll(data):
    try:
        dy = int(data.get('dy', 0))
        if dy != 0:
            clamped = max(-SCROLL_CLAMP_MAX, min(SCROLL_CLAMP_MAX, dy))
            ctypes.windll.user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, clamped * SCROLL_MULTIPLIER, 0)
    except: pass

@socketio.on('text')
def handle_text(data):
    try:
        text = data.get('text', '')
        if text:
            pyperclip.copy(text)
            pyautogui.hotkey('ctrl', 'v')
            print(f"Pasted text")
    except: pass

@socketio.on('key')
def handle_key(data):
    try:
        key = data.get('key', '')
        if key:
            if '+' in key:
                pyautogui.hotkey(*key.split('+'))
            else:
                pyautogui.press(key)
    except: pass

@socketio.on('relay')
def handle_relay(data):
    emit('relay', data, broadcast=True)

@socketio.on('server_exec')
def handle_server_exec(data):
    action = data.get('action', '')
    try:
        if action == 'display_switch':
            mode = data.get('mode', 'extend')
            valid_modes = ['extend', 'external', 'clone', 'internal']
            if mode in valid_modes:
                subprocess.run(['DisplaySwitch.exe', f'/{mode}'], shell=True)
                print(f"Server Exec: DisplaySwitch /{mode}")
        elif action == 'key':
            key = data.get('key', '')
            if key:
                if '+' in key:
                    pyautogui.hotkey(*key.split('+'))
                else:
                    pyautogui.press(key)
    except Exception as e:
        print(f"Server Exec Error: {e}")

# --- GUI MainWindow ---
class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle(f"Mouse Server v{VERSION}")
        self.setMinimumSize(600, 400)
        self.setup_ui()
        self.setup_tray()
        
        try:
            hostname = socket.gethostname()
            self.local_ip = socket.gethostbyname(hostname)
        except:
            self.local_ip = "127.0.0.1"
            hostname = "localhost"
        
        self.info_label.setText(f"<b>URL:</b> https://{hostname}.local:{PORT}<br><b>IP:</b> {self.local_ip}")
        
        signals.log_msg.connect(self.append_log)
        signals.status_update.connect(self.update_status)
        
        threading.Thread(target=run_flask_server, daemon=True).start()

    def setup_ui(self):
        central_widget = QWidget()
        self.setCentralWidget(central_widget)
        layout = QVBoxLayout(central_widget)
        
        info_panel = QWidget()
        info_layout = QHBoxLayout(info_panel)
        self.info_label = QLabel("Initializing...")
        self.info_label.setFont(QFont("Segoe UI", 10))
        
        self.status_label = QLabel(f"Clients: 0 | Monitors: {cached_monitor_count}")
        self.status_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        self.status_label.setStyleSheet("color: #4CAF50; font-weight: bold;")
        
        info_layout.addWidget(self.info_label)
        info_layout.addStretch()
        info_layout.addWidget(self.status_label)
        layout.addWidget(info_panel)
        
        self.log_console = QTextEdit()
        self.log_console.setReadOnly(True)
        self.log_console.setStyleSheet("""
            QTextEdit {
                background-color: #1e1e1e;
                color: #d4d4d4;
                font-family: 'Consolas', 'Courier New';
                font-size: 10pt;
                border-radius: 5px;
                padding: 10px;
            }
        """)
        layout.addWidget(self.log_console)
        
        footer = QLabel(f"Mouse Server v{VERSION} | Ready")
        footer.setStyleSheet("color: #888; font-size: 9pt;")
        layout.addWidget(footer)

    def setup_tray(self):
        self.tray_icon = QSystemTrayIcon(self)
        pixmap = QPixmap(32, 32)
        pixmap.fill(QColor("#2196F3"))
        self.tray_icon.setIcon(QIcon(pixmap))
        
        tray_menu = QMenu()
        show_action = QAction("表示", self)
        show_action.triggered.connect(self.show)
        exit_action = QAction("終了", self)
        exit_action.triggered.connect(QApplication.instance().quit)
        
        tray_menu.addAction(show_action)
        tray_menu.addSeparator()
        tray_menu.addAction(exit_action)
        
        self.tray_icon.setContextMenu(tray_menu)
        self.tray_icon.show()
        self.tray_icon.activated.connect(self.on_tray_activated)

    def on_tray_activated(self, reason):
        if reason == QSystemTrayIcon.Trigger:
            if self.isVisible(): self.hide()
            else: self.show(); self.raise_(); self.activateWindow()

    @Slot(str)
    def append_log(self, text):
        self.log_console.append(f"[{time.strftime('%H:%M:%S')}] {text}")
        self.log_console.verticalScrollBar().setValue(self.log_console.verticalScrollBar().maximum())

    @Slot(dict)
    def update_status(self, data):
        c = data.get('clients', 0)
        m = data.get('monitors', 1)
        self.status_label.setText(f"Clients: {c} | Monitors: {m}")

    def closeEvent(self, event):
        if self.tray_icon.isVisible():
            self.hide()
            event.ignore()

if __name__ == '__main__':
    threading.Thread(target=monitor_watcher_thread, daemon=True).start()
    
    qt_app = QApplication(sys.argv)
    qt_app.setQuitOnLastWindowClosed(False)
    
    signals = ServerSignals()
    
    sys.stdout = StreamRedirector(signals.log_msg)
    sys.stderr = StreamRedirector(signals.log_msg)
    
    window = MainWindow()
    window.show()
    
    sys.exit(qt_app.exec())
