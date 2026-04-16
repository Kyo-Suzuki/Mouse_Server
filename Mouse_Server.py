import os
import sys
import ctypes

# DPI設定
os.environ["QT_ENABLE_HIGHDPI_SCALING"] = "1"
os.environ["QT_LOGGING_RULES"] = "qt.qpa.window=false"

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(1)
except Exception:
    pass

import logging
import threading
import json
import socket
import time
import subprocess
import pythoncom
import wmi
import pyautogui
import pyperclip
from flask import Flask, render_template, request, jsonify, make_response, send_from_directory
from flask_socketio import SocketIO, emit
from PySide6.QtWidgets import (QApplication, QMainWindow, QTextEdit, QVBoxLayout, 
                             QWidget, QLabel, QSystemTrayIcon, QMenu, QHBoxLayout,
                             QPushButton, QLineEdit, QFrame, QScrollArea, QSizePolicy)
from PySide6.QtCore import Qt, Signal, QObject, Slot, QTimer
from PySide6.QtGui import QIcon, QAction, QPixmap, QColor, QFont, QClipboard

# ==========================================
# 定数・初期設定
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
SCROLL_MULTIPLIER = 3
SCROLL_CLAMP_MAX = 60

def is_admin():
    try:
        return ctypes.windll.shell32.IsUserAnAdmin() != 0
    except:
        return False

# ==========================================
# サーバー管理クラス
# ==========================================
class ServerManager(QObject):
    status_changed = Signal(bool)
    clients_updated = Signal(list)
    log_msg = Signal(str)
    monitor_updated = Signal(int)

    def __init__(self):
        super().__init__()
        self.app = Flask(__name__, 
                        template_folder=resource_path('templates'), 
                        static_folder=resource_path('static'))
        self.app.config['SECRET_KEY'] = 'mouse-secret'
        self.socketio = SocketIO(self.app, async_mode='threading', cors_allowed_origins='*')
        self.server_thread = None
        self.is_running = False
        self.connected_ips = {} # {sid: ip}
        self.port = 5000
        
        self.setup_routes()
        self.setup_socket_events()
        logging.getLogger('werkzeug').setLevel(logging.CRITICAL)

    def setup_routes(self):
        @self.app.route('/')
        def index(): return render_template('index.html', version=VERSION)
        
        @self.app.route('/api/status')
        def status():
            return jsonify({'clients': len(self.connected_ips), 'monitors': cached_monitor_count, 'version': VERSION})

        @self.app.route('/api/modules')
        def list_modules():
            modules_dir = os.path.join(self.app.static_folder, 'modules')
            if not os.path.exists(modules_dir): return jsonify([])
            return jsonify([f for f in os.listdir(modules_dir) if f.endswith('.js')])

        @self.app.route('/sw.js')
        def serve_sw():
            response = make_response(render_template('sw.js', version=VERSION))
            response.headers['Content-Type'] = 'application/javascript'
            return response

        @self.app.route('/manifest.json')
        def serve_manifest():
            return send_from_directory('static', 'manifest.json', mimetype='application/json')

        @self.app.route('/static/<path:path>')
        def serve_static(path): return send_from_directory('static', path)

    def setup_socket_events(self):
        @self.socketio.on('connect')
        def handle_connect():
            ip = request.remote_addr
            self.connected_ips[request.sid] = ip
            self.log_msg.emit(f"🔌 Connected: {ip}")
            self.update_ui_clients()

        @self.socketio.on('disconnect')
        def handle_disconnect():
            ip = self.connected_ips.pop(request.sid, "Unknown")
            self.log_msg.emit(f"🚪 Disconnected: {ip}")
            self.update_ui_clients()

        @self.socketio.on('move')
        def handle_move(data):
            try:
                dx, dy = int(data.get('dx', 0)), int(data.get('dy', 0))
                if dx or dy: fast_move_relative(dx, dy)
            except: pass

        @self.socketio.on('mouse_down')
        def handle_mouse_down(data):
            try:
                btn = data.get('button', 'left')
                flag = 0x0002 if btn == 'left' else 0x0008
                ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
            except: pass

        @self.socketio.on('mouse_up')
        def handle_mouse_up(data):
            try:
                btn = data.get('button', 'left')
                flag = 0x0004 if btn == 'left' else 0x0010
                ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
            except: pass

        @self.socketio.on('click')
        def handle_click(data):
            try:
                btn = data.get('button', 'left')
                double = data.get('double', False)
                flags = {'left': (0x0002, 0x0004), 'right': (0x0008, 0x0010), 'middle': (0x0020, 0x0040)}.get(btn, (0x0002, 0x0004))
                ctypes.windll.user32.mouse_event(flags[0], 0, 0, 0, 0)
                ctypes.windll.user32.mouse_event(flags[1], 0, 0, 0, 0)
                if double:
                    time.sleep(0.05)
                    ctypes.windll.user32.mouse_event(flags[0], 0, 0, 0, 0)
                    ctypes.windll.user32.mouse_event(flags[1], 0, 0, 0, 0)
            except: pass

        @self.socketio.on('scroll')
        def handle_scroll(data):
            try:
                dy = int(data.get('dy', 0))
                if dy:
                    clamped = max(-SCROLL_CLAMP_MAX, min(SCROLL_CLAMP_MAX, dy))
                    ctypes.windll.user32.mouse_event(0x0800, 0, 0, clamped * SCROLL_MULTIPLIER, 0)
            except: pass

        @self.socketio.on('text')
        def handle_text(data):
            try:
                text = data.get('text', '')
                if text:
                    pyperclip.copy(text)
                    pyautogui.hotkey('ctrl', 'v')
                    self.log_msg.emit(f"⌨️ Pasted text: {text[:20]}...")
            except: pass

        @self.socketio.on('key')
        def handle_key(data):
            try:
                key = data.get('key', '')
                if key:
                    if '+' in key: pyautogui.hotkey(*key.split('+'))
                    else: pyautogui.press(key)
            except: pass

        @self.socketio.on('relay')
        def handle_relay(data):
            emit('relay', data, broadcast=True)

        @self.socketio.on('server_exec')
        def handle_server_exec(data):
            action = data.get('action', '')
            try:
                if action == 'display_switch':
                    mode = data.get('mode', 'extend')
                    subprocess.run(['DisplaySwitch.exe', f'/{mode}'], shell=True)
                    self.log_msg.emit(f"🖥️ DisplaySwitch: {mode}")
                elif action == 'key':
                    key = data.get('key', '')
                    if key:
                        if '+' in key: pyautogui.hotkey(*key.split('+'))
                        else: pyautogui.press(key)
            except: pass

    def update_ui_clients(self):
        self.clients_updated.emit(list(set(self.connected_ips.values())))

    def start_server(self, port):
        if self.is_running: return
        self.port = port
        cert, key = resource_path('cert.pem'), resource_path('key.pem')
        if not os.path.exists(cert) or not os.path.exists(key):
            self.log_msg.emit("❌ SSL Files Missing!")
            return

        def run():
            try:
                self.is_running = True
                self.status_changed.emit(True)
                self.socketio.run(self.app, host='0.0.0.0', port=self.port, 
                                 ssl_context=(cert, key), allow_unsafe_werkzeug=True)
            except Exception as e:
                self.log_msg.emit(f"❌ Server Error: {e}")
                self.stop_server()

        self.server_thread = threading.Thread(target=run, daemon=True)
        self.server_thread.start()

    def stop_server(self):
        if not self.is_running: return
        self.is_running = False
        self.status_changed.emit(False)
        self.log_msg.emit("⏹️ Server Stopped")

# --- Mouse/Monitor Utils ---
def fast_move_relative(dx, dy):
    extra = ctypes.c_ulong(0)
    ii_ = INPUT_I()
    ii_.mi = MOUSEINPUT(dx, dy, 0, 0x0001, 0, ctypes.pointer(extra))
    x = INPUT(0, ii_)
    ctypes.windll.user32.SendInput(1, ctypes.pointer(x), ctypes.sizeof(x))

class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", ctypes.c_long), ("dy", ctypes.c_long), ("mouseData", ctypes.c_ulong), ("dwFlags", ctypes.c_ulong), ("time", ctypes.c_ulong), ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong))]
class INPUT_I(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT)]
class INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_ulong), ("ii", INPUT_I)]

# --- Monitor Detection (Fallback logic) ---
def get_monitor_count():
    try:
        pythoncom.CoInitialize()
        c = wmi.WMI(namespace="root\\wmi")
        return len(c.WmiMonitorDescriptorMethods())
    except:
        return 1
    finally:
        pythoncom.CoUninitialize()

cached_monitor_count = 1

def monitor_watcher_thread(signal_emitter):
    global cached_monitor_count
    # 初回取得
    cached_monitor_count = get_monitor_count()
    signal_emitter.emit(cached_monitor_count)
    
    pythoncom.CoInitialize()
    try:
        c = wmi.WMI(namespace="root\\wmi")
        creation_watcher = c.watch_for(notification_type="Creation", wmi_class="WmiMonitorDescriptorMethods")
        deletion_watcher = c.watch_for(notification_type="Deletion", wmi_class="WmiMonitorDescriptorMethods")
        
        while True:
            # WMIイベント待機 (短めのタイムアウトで定期的に強制リフレッシュも兼ねる)
            try:
                creation_watcher(timeout_ms=2000)
            except wmi.x_wmi_timed_out:
                try:
                    deletion_watcher(timeout_ms=500)
                except wmi.x_wmi_timed_out:
                    pass
            
            # イベントがあった、またはタイムアウト後の定期チェック
            new_count = get_monitor_count()
            if new_count != cached_monitor_count:
                cached_monitor_count = new_count
                signal_emitter.emit(cached_monitor_count)
    except:
        # 万が一スレッドが失敗した場合は定期ポーリングに切り替え
        while True:
            time.sleep(5)
            new_count = get_monitor_count()
            if new_count != cached_monitor_count:
                cached_monitor_count = new_count
                signal_emitter.emit(cached_monitor_count)
    finally:
        pythoncom.CoUninitialize()

# ==========================================
# GUI (MainWindow)
# ==========================================
class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.server = ServerManager()
        self.setWindowTitle("Mouse Server")
        self.setMinimumSize(450, 600)
        self.setup_ui()
        self.setup_tray()
        self.setup_connections()
        
        self.update_monitor_info(1)
        threading.Thread(target=monitor_watcher_thread, args=(self.server.monitor_updated,), daemon=True).start()
        QTimer.singleShot(100, self.toggle_server)

    def setup_ui(self):
        self.setStyleSheet("""
            QMainWindow { background-color: #f5f7fa; }
            QWidget#mainContainer { background-color: #ffffff; border-radius: 15px; }
            QLabel { color: #333; font-family: 'Segoe UI', sans-serif; }
            QPushButton { 
                border-radius: 8px; font-weight: bold; padding: 10px; 
                border: none; background-color: #e0e6ed; color: #444;
            }
            QPushButton:hover { background-color: #d1d9e6; }
            QPushButton#btnPrimary { background-color: #007bff; color: white; }
            QPushButton#btnPrimary:hover { background-color: #0056b3; }
            QPushButton#btnStop { background-color: #ff4757; color: white; }
            QLineEdit { 
                padding: 8px; border: 2px solid #e0e6ed; border-radius: 8px; 
                background: white; selection-background-color: #007bff;
            }
            QFrame#card { background: white; border-radius: 12px; border: 1px solid #edf2f7; }
        """)

        central = QWidget()
        self.setCentralWidget(central)
        root_layout = QVBoxLayout(central)
        root_layout.setContentsMargins(20, 20, 20, 20)

        container = QWidget()
        container.setObjectName("mainContainer")
        layout = QVBoxLayout(container)
        layout.setContentsMargins(25, 25, 25, 25)
        root_layout.addWidget(container)

        header = QHBoxLayout()
        admin_label = QLabel("ADMIN" if is_admin() else "USER")
        admin_label.setStyleSheet(f"background: {'#ff4757' if is_admin() else '#48c0b0'}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: bold;")
        version_label = QLabel(f"v{VERSION}")
        version_label.setStyleSheet("color: #a0aec0; font-size: 12px;")
        header.addWidget(admin_label)
        header.addStretch()
        header.addWidget(version_label)
        layout.addLayout(header)

        title = QLabel("Mouse Server")
        title.setStyleSheet("font-size: 24px; font-weight: 800; color: #1a202c; margin-top: 10px; margin-bottom: 20px;")
        layout.addWidget(title)

        port_card = QFrame()
        port_card.setObjectName("card")
        port_layout = QHBoxLayout(port_card)
        port_layout.addWidget(QLabel("ポート番号:"))
        self.port_input = QLineEdit("5000")
        self.port_input.setFixedWidth(80)
        self.port_input.setAlignment(Qt.AlignCenter)
        port_layout.addWidget(self.port_input)
        port_layout.addStretch()
        self.btn_toggle = QPushButton("サーバー起動")
        self.btn_toggle.setObjectName("btnPrimary")
        self.btn_toggle.setFixedWidth(120)
        port_layout.addWidget(self.btn_toggle)
        layout.addWidget(port_card)

        status_grid = QHBoxLayout()
        self.card_clients = self.create_status_card("接続中", "0")
        self.card_monitors = self.create_status_card("モニター", "1")
        status_grid.addWidget(self.card_clients)
        status_grid.addWidget(self.card_monitors)
        layout.addLayout(status_grid)

        self.url_card = QFrame()
        self.url_card.setObjectName("card")
        url_layout = QVBoxLayout(self.url_card)
        self.url_text = QLabel("---")
        self.url_text.setStyleSheet("font-size: 14px; font-weight: bold; color: #007bff; border: 1px dashed #007bff; padding: 10px; border-radius: 5px;")
        self.url_text.setAlignment(Qt.AlignCenter)
        btn_copy = QPushButton("URLをコピー")
        url_layout.addWidget(self.url_text)
        url_layout.addWidget(btn_copy)
        layout.addWidget(self.url_card)
        btn_copy.clicked.connect(self.copy_url)

        client_title = QLabel("接続中のデバイス")
        client_title.setStyleSheet("font-weight: bold; color: #4a5568; margin-top: 15px;")
        layout.addWidget(client_title)
        self.client_list = QLabel("なし")
        self.client_list.setStyleSheet("color: #718096; font-size: 12px;")
        layout.addWidget(self.client_list)

        log_header = QHBoxLayout()
        log_title = QLabel("システムログ")
        log_title.setStyleSheet("font-size: 12px; font-weight: bold; color: #a0aec0;")
        self.btn_log_toggle = QPushButton("表示")
        self.btn_log_toggle.setFixedSize(50, 25)
        log_header.addWidget(log_title)
        log_header.addStretch()
        log_header.addWidget(self.btn_log_toggle)
        layout.addLayout(log_header)

        self.log_area = QTextEdit()
        self.log_area.setReadOnly(True)
        self.log_area.setVisible(False)
        self.log_area.setStyleSheet("background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 11px;")
        layout.addWidget(self.log_area)

        layout.addStretch()
        self.btn_toggle.clicked.connect(self.toggle_server)
        self.btn_log_toggle.clicked.connect(self.toggle_log_vis)

    def setup_tray(self):
        self.tray_icon = QSystemTrayIcon(self)
        pixmap = QPixmap(32, 32)
        pixmap.fill(QColor("#007bff"))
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

    def create_status_card(self, title, val):
        card = QFrame(); card.setObjectName("card")
        l = QVBoxLayout(card)
        t = QLabel(title); t.setStyleSheet("font-size: 11px; color: #718096;")
        v = QLabel(val); v.setStyleSheet("font-size: 20px; font-weight: bold; color: #2d3748;")
        v.setAlignment(Qt.AlignCenter)
        l.addWidget(t); l.addWidget(v)
        card.value_label = v
        return card

    def setup_connections(self):
        self.server.log_msg.connect(self.append_log)
        self.server.status_changed.connect(self.on_status_changed)
        self.server.clients_updated.connect(self.update_client_list)
        self.server.monitor_updated.connect(self.update_monitor_info)

    def toggle_server(self):
        if self.server.is_running: self.server.stop_server()
        else:
            try: self.server.start_server(int(self.port_input.text()))
            except: self.append_log("❌ Invalid Port")

    def on_status_changed(self, running):
        if running:
            self.btn_toggle.setText("停止")
            self.btn_toggle.setObjectName("btnStop")
            self.port_input.setEnabled(False)
            self.url_text.setText(f"https://{socket.gethostname()}.local:{self.server.port}")
        else:
            self.btn_toggle.setText("サーバー起動")
            self.btn_toggle.setObjectName("btnPrimary")
            self.port_input.setEnabled(True)
            self.url_text.setText("---")
        self.btn_toggle.setStyle(self.btn_toggle.style())

    def update_client_list(self, ips):
        self.card_clients.value_label.setText(str(len(ips)))
        self.client_list.setText(", ".join(ips) if ips else "なし")

    def update_monitor_info(self, count):
        self.card_monitors.value_label.setText(str(count))

    def copy_url(self):
        url = self.url_text.text()
        if url != "---":
            QApplication.clipboard().setText(url)
            self.append_log("📋 URL copied")

    def toggle_log_vis(self):
        self.log_area.setVisible(not self.log_area.isVisible())
        self.btn_log_toggle.setText("隠す" if self.log_area.isVisible() else "表示")

    def append_log(self, text):
        self.log_area.append(f"[{time.strftime('%H:%M:%S')}] {text}")

    def closeEvent(self, event):
        if self.tray_icon.isVisible():
            self.hide()
            event.ignore()

if __name__ == '__main__':
    qt_app = QApplication(sys.argv)
    qt_app.setQuitOnLastWindowClosed(False)
    window = MainWindow()
    window.show()
    sys.exit(qt_app.exec())
