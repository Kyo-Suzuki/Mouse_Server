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
                             QPushButton, QLineEdit, QFrame, QScrollArea, QSizePolicy,
                             QTabWidget, QCheckBox, QSplitter, QTextBrowser)
from PySide6.QtCore import Qt, Signal, QObject, Slot, QTimer
from PySide6.QtGui import QIcon, QAction, QPixmap, QColor, QFont, QClipboard, QIntValidator, QTextCursor, QPainter, QImage

def resource_path(relative_path):
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath("."), relative_path)

def get_app_icon():
    icon_candidates = [
        os.path.join(os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__), 'icon', 'app_icon.ico'),
        resource_path(os.path.join('icon', 'app_icon.ico')),
        resource_path(os.path.join('static', 'iOS_icon.png')),
    ]
    for icon_path in icon_candidates:
        if os.path.exists(icon_path):
            return QIcon(icon_path)
    return QIcon()

def get_tray_mask_path():
    mask_candidates = [
        os.path.join(os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__), 'icon', 'task_key.png'),
        resource_path(os.path.join('icon', 'task_key.png')),
    ]
    for mask_path in mask_candidates:
        if os.path.exists(mask_path):
            return mask_path
    return None

def get_tray_line_path():
    line_candidates = [
        os.path.join(os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__), 'icon', 'task_line.png'),
        resource_path(os.path.join('icon', 'task_line.png')),
    ]
    for line_path in line_candidates:
        if os.path.exists(line_path):
            return line_path
    return None

# 実行ファイルと同じディレクトリの config.json を指す
CONFIG_FILE = os.path.join(os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__), 'config.json')

def get_modules_dir():
    """プロジェクト直下（またはEXEの隣）にある modules フォルダを優先し、なければ内蔵リソースを返す"""
    # 開発時は __file__ の場所、EXE時は sys.executable の場所
    base_dir = os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__)
    external_dir = os.path.normpath(os.path.join(base_dir, 'modules'))
    
    if os.path.exists(external_dir):
        return external_dir
    # 予備として内蔵リソースを返す
    return resource_path(os.path.join('static', 'modules'))

def load_config():
    default_config = {"port": 5000, "firewall_registered": False}
    try:
        if os.path.exists(CONFIG_FILE):
            with open(CONFIG_FILE, 'r') as f:
                data = json.load(f)
                return {**default_config, **data}
    except Exception as e:
        print(f"Load config error: {e}")
    return default_config

def save_config(config):
    try:
        with open(CONFIG_FILE, 'w') as f:
            json.dump(config, f, indent=4)
    except Exception as e:
        print(f"Save config error: {e}")

def register_self_to_firewall(log_callback=None):
    """Windowsファイアウォールに登録する（パスの不一致もチェック）"""
    if not getattr(sys, 'frozen', False):
        return False
    
    try:
        exe_path = os.path.abspath(sys.executable)
        app_name = "MouseServer"
        
        # 画面を表示させないための設定
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0 
        
        # 既存ルールの「プログラムパス」を取得して比較する
        check_cmd = ['powershell', '-NonInteractive', '-NoProfile', '-Command', 
                     f"Get-NetFirewallRule -DisplayName '{app_name}' -ErrorAction SilentlyContinue | Get-NetFirewallApplicationFilter | Select-Object -ExpandProperty Program"]
        result = subprocess.run(check_cmd, capture_output=True, text=True, startupinfo=startupinfo, creationflags=subprocess.CREATE_NO_WINDOW)
        
        existing_path = result.stdout.strip()
        
        # ルールがない、またはパスが自分と違う場合
        if not existing_path or existing_path.lower() != exe_path.lower():
            if log_callback: log_callback("ファイアウォール ルールを更新しています...")
            
            # 古いルールがあれば削除
            if existing_path:
                remove_cmd = ['powershell', '-NonInteractive', '-NoProfile', '-Command', 
                             f"Remove-NetFirewallRule -DisplayName '{app_name}' -ErrorAction SilentlyContinue"]
                subprocess.run(remove_cmd, startupinfo=startupinfo, creationflags=subprocess.CREATE_NO_WINDOW)

            # 新しいパスで登録
            add_cmd = [
                "powershell", '-NonInteractive', '-NoProfile', '-WindowStyle', 'Hidden', '-Command',
                f"New-NetFirewallRule -DisplayName '{app_name}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort Any -Program '{exe_path}' -Profile Any"
            ]
            subprocess.run(add_cmd, capture_output=True, text=True, check=True, startupinfo=startupinfo, creationflags=subprocess.CREATE_NO_WINDOW)
            
            if log_callback: log_callback("ファイアウォール ルールを更新しました。")
            return True
        return True
    except Exception as e:
        if log_callback: log_callback(f"ファイアウォール ルール更新失敗: {e}")
    return False

def load_version():
    try:
        with open(resource_path('version.json'), 'r') as f:
            return json.load(f).get('version', '0.0.0')
    except Exception:
        return "0.0.0"

# ==========================================
# タスクスケジューラ ユーティリティ
# ==========================================
TASK_NAME = "MouseServer_AutoStart"

def is_task_registered():
    """タスクスケジューラに自動起動タスクが登録済みかどうかを確認する。
    登録済みの場合は設定されている実行パスを返し、未登録ならFalseを返す"""
    try:
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0
        # タスクの詳細をXMLで取得して実行パスを確認する
        result = subprocess.run(
            ['schtasks', '/Query', '/TN', TASK_NAME, '/XML'],
            capture_output=True, text=True, startupinfo=startupinfo,
            creationflags=subprocess.CREATE_NO_WINDOW
        )
        if result.returncode == 0:
            import xml.etree.ElementTree as ET
            try:
                root = ET.fromstring(result.stdout)
                # XMLの名前空間対応
                ns = {'ts': 'http://schemas.microsoft.com/windows/2004/02/mit/task'}
                command = root.find('.//ts:Exec/ts:Command', ns)
                if command is not None:
                    # 前後のクォートを取り除く
                    return command.text.strip('"')
                return True
            except:
                return True
        return False
    except Exception:
        return False

def register_startup_task(log_callback=None):
    """タスクスケジューラにログオン時・最上位権限で自動起動するタスクを登録する"""
    if not getattr(sys, 'frozen', False):
        return False
    try:
        exe_path = os.path.abspath(sys.executable)
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0
        result = subprocess.run(
            [
                'schtasks', '/Create', '/F',
                '/TN', TASK_NAME,
                '/TR', f'"{exe_path}"',
                '/SC', 'ONLOGON',
                '/RL', 'HIGHEST',
                '/DELAY', '0000:05',
            ],
            capture_output=True, text=True, startupinfo=startupinfo,
            creationflags=subprocess.CREATE_NO_WINDOW
        )
        if result.returncode == 0:
            if log_callback: log_callback("自動起動タスクを登録しました。")
            return True
        else:
            if log_callback: log_callback(f"タスク登録失敗: {result.stderr.strip()}")
            return False
    except Exception as e:
        if log_callback: log_callback(f"タスク登録エラー: {e}")
        return False

def unregister_startup_task(log_callback=None):
    """タスクスケジューラから自動起動タスクを削除する"""
    try:
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0
        result = subprocess.run(
            ['schtasks', '/Delete', '/F', '/TN', TASK_NAME],
            capture_output=True, text=True, startupinfo=startupinfo,
            creationflags=subprocess.CREATE_NO_WINDOW
        )
        if result.returncode == 0:
            if log_callback: log_callback("自動起動タスクを解除しました。")
            return True
        else:
            if log_callback: log_callback(f"タスク解除失敗: {result.stderr.strip()}")
            return False
    except Exception as e:
        if log_callback: log_callback(f"タスク解除エラー: {e}")
        return False

VERSION = load_version()
SCROLL_MULTIPLIER = 3
SCROLL_CLAMP_MAX = 60

# カラーテーマ設定（サーバー・iPhone共通）
COLOR_THEME = {
    'none': '#666666',       # 待機中 / オフライン
    'connected': '#33cc33', # 接続中（緑）
    'relay': '#0099ff',      # ビデオ連携中（青）
    'mixed': '#ff0099',      # 混合：自分 ＋ ビデオ連携（赤）
}

def is_admin():
    try:
        return ctypes.windll.shell32.IsUserAnAdmin() != 0
    except:
        return False

# ==========================================
# 例外機能: PotPlayer 連携モジュール (安全・隔離設計)
# ==========================================
# ==========================================
# ビデオモニター・プラグイン（ハンドラ定義）
# ==========================================

def handle_potplayer_monitor():
    """PotPlayer用のデータ取得ハンドラ"""
    try:
        # クラス名 'PotPlayer64' または 'PotPlayer' のウィンドウを探す
        hwnd_target = ctypes.windll.user32.FindWindowW("PotPlayer64", None)
        if not hwnd_target:
            hwnd_target = ctypes.windll.user32.FindWindowW("PotPlayer", None)
        
        if not hwnd_target:
            return None

        WM_USER = 0x0400
        POT_GET_CURRENT_TIME = 0x5004
        POT_GET_TOTAL_TIME = 0x5002
        POT_GET_STATUS = 0x5006  # 状態取得（-1: なし, 1: 停止/一時停止, 2: 再生中）

        # SendMessageW(hwnd, msg, wParam, lParam)
        current_time_ms = ctypes.windll.user32.SendMessageW(hwnd_target, WM_USER, POT_GET_CURRENT_TIME, 0)
        total_time_ms = ctypes.windll.user32.SendMessageW(hwnd_target, WM_USER, POT_GET_TOTAL_TIME, 0)
        status = ctypes.windll.user32.SendMessageW(hwnd_target, WM_USER, POT_GET_STATUS, 0)
        
        is_playing = (status == 2)

        return (current_time_ms, total_time_ms, is_playing)
    except Exception:
        return None

# モニター対象アプリのレジストリ
# キー: プロセス名のキーワード (小文字)
# 値: データ取得用関数
VIDEO_MONITOR_REGISTRY = {
    "potplayer": handle_potplayer_monitor,
    # "***player": handle_***player_monitor, # 将来の追加イメージ
}

def get_monitor_data(app_name):
    """アクティブなアプリ名に基づいて適切なモニターハンドラを実行しデータを取得する"""
    if not app_name:
        return None
    
    app_lower = app_name.lower()
    for key, handler in VIDEO_MONITOR_REGISTRY.items():
        if key in app_lower:
            return handler()
    return None

def is_monitor_target(app_name):
    """アプリ名がモニター対象のリストに含まれているか確認する"""
    if not app_name:
        return False
    app_lower = app_name.lower()
    return any(key in app_lower for key in VIDEO_MONITOR_REGISTRY)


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
        self.active_app = ""
        self.app = Flask(__name__, 
                        template_folder=resource_path('templates'), 
                        static_folder=resource_path('static'))
        self.app.config['SECRET_KEY'] = 'mouse-secret'
        self.socketio = SocketIO(self.app, async_mode='threading', cors_allowed_origins='*')
        self.server_thread = None
        self.is_running = False
        self.connected_ips = {} # {sid: ip}
        self.held_keys_by_sid = {}
        self.client_count_changed = None
        self.request_monitor_refresh = None
        self.port = 5000
        
        self.setup_routes()
        self.setup_socket_events()
        self.monitor_updated.connect(self.broadcast_monitor_status)
        logging.getLogger('werkzeug').setLevel(logging.CRITICAL)

    def setup_routes(self):
        @self.app.route('/')
        def index(): return render_template('index.html', version=VERSION)
        
        @self.app.route('/api/status')
        def status():
            return jsonify({'clients': len(self.connected_ips), 'monitors': cached_monitor_count, 'version': VERSION})

        @self.app.route('/api/modules')
        def list_modules():
            modules_dir = get_modules_dir()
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

        @self.app.route('/static/modules/<path:path>')
        def serve_modules(path):
            return send_from_directory(get_modules_dir(), path)

        @self.app.route('/static/<path:path>')
        def serve_static(path): return send_from_directory('static', path)

    def setup_socket_events(self):
        def release_held_keys_for_sid(sid):
            held_keys = self.held_keys_by_sid.pop(sid, set())
            for key in held_keys:
                try:
                    pyautogui.keyUp(key)
                except Exception:
                    pass

        @self.socketio.on('connect')
        def handle_connect():
            ip = request.remote_addr
            # typeとnameパラメータを取得
            client_type = request.args.get('type', 'unknown')
            relay_name = request.args.get('name')
            
            # relayの場合は [relay:名前] 形式にする
            info = client_type
            if client_type == 'relay' and relay_name:
                info = f"relay:{relay_name}"
            
            self.connected_ips[request.sid] = {
                'ip': ip,
                'info': info,
                'time': time.strftime('%H:%M:%S')
            }
            self.held_keys_by_sid.setdefault(request.sid, set())
            self.log_msg.emit(f"接続: {ip} [{info}]")
            self.update_ui_clients()
            # relay接続時はビデオリレー状態が変わるので全員に通知、それ以外は自分だけに送る
            if client_type == 'relay':
                self.broadcast_monitor_status(cached_monitor_count)
            else:
                self.broadcast_monitor_status(cached_monitor_count, sid=request.sid)
                # コントローラー再接続時、relay:videoが繋がっていれば現在時間を取得依頼する
                is_relay, is_monitor = self.get_video_status()
                if is_relay or is_monitor:
                    self.socketio.emit('request_video_status', {})
                
                # モニター対象アプリ（PotPlayerなど）がアクティブな場合、直接データを取得して再接続したクライアントに送信する
                if is_monitor:
                    def _send_initial_monitor_data(sid, app_name):
                        # メディアが読み込まれていれば取得して送信（最大5回リトライ）
                        for _ in range(5):
                            monitor_data = get_monitor_data(app_name)
                            if monitor_data:
                                c, t, p = monitor_data
                                if t > 0:
                                    self.socketio.emit('relay', {
                                        'type': 'video_time_update',
                                        'currentTime': c / 1000.0,
                                        'duration': t / 1000.0,
                                        'isPlaying': p,
                                        'playbackRate': 1.0
                                    }, to=sid)
                                    break
                            time.sleep(0.1)
                    threading.Thread(target=_send_initial_monitor_data, args=(request.sid, self.active_app), daemon=True).start()

        @self.socketio.on('disconnect')
        def handle_disconnect():
            release_held_keys_for_sid(request.sid)
            client_data = self.connected_ips.pop(request.sid, None)
            if isinstance(client_data, dict):
                self.log_msg.emit(f"切断: {client_data['ip']} [{client_data['info']}]")
            else:
                self.log_msg.emit("切断: 不明なクライアント")
            self.update_ui_clients()
            self.broadcast_monitor_status(cached_monitor_count)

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
                flag = {'left': 0x0002, 'right': 0x0008, 'middle': 0x0020}.get(btn, 0x0002)
                ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
            except: pass

        @self.socketio.on('mouse_up')
        def handle_mouse_up(data):
            try:
                btn = data.get('button', 'left')
                flag = {'left': 0x0004, 'right': 0x0010, 'middle': 0x0040}.get(btn, 0x0004)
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
                    self.log_msg.emit(f"テキスト貼り付け: {text[:20]}...")
            except: pass

        def _sync_potplayer_after_key():
            """PotPlayerアクティブ時にキー操作後の状態を遅延取得してiPhoneに送信する共通関数"""
            if not (self.active_app and 'potplayer' in self.active_app.lower()):
                return
            try:
                import threading
                def _do_sync():
                    # 最大2秒間、メディアが読み込まれるまでリトライ
                    for _ in range(20):
                        time.sleep(0.1)
                        # プラグイン経由で現在のアプリに適したデータを取得
                        pot_data = get_monitor_data(self.active_app)
                        if pot_data:
                            c, t, p = pot_data
                            # -1 (メディアなし) でない、かつ時間が取れている場合に送信
                            if t > 0:
                                self.socketio.emit('relay', {
                                    'type': 'video_time_update',
                                    'currentTime': c / 1000.0,
                                    'duration': t / 1000.0,
                                    'isPlaying': p,
                                    'playbackRate': 1.0
                                })
                                break
                threading.Thread(target=_do_sync, daemon=True).start()
            except Exception:
                pass

        @self.socketio.on('key')
        def handle_key(data):
            try:
                key = data.get('key', '')
                if key:
                    if '+' in key: pyautogui.hotkey(*key.split('+'))
                    else: pyautogui.press(key)
                    _sync_potplayer_after_key()
            except: pass

        @self.socketio.on('key_down')
        def handle_key_down(data):
            try:
                key = data.get('key', '')
                if key:
                    pyautogui.keyDown(key)
                    self.held_keys_by_sid.setdefault(request.sid, set()).add(key)
            except: pass

        @self.socketio.on('key_up')
        def handle_key_up(data):
            try:
                key = data.get('key', '')
                if key:
                    pyautogui.keyUp(key)
                    self.held_keys_by_sid.setdefault(request.sid, set()).discard(key)
            except: pass

        @self.socketio.on('relay')
        def handle_relay(data):
            emit('relay', data, broadcast=True)

        @self.socketio.on('smart_key')
        def handle_smart_key(data):
            # data は { "app_name": { "type": "key", "key": "..." }, "default": { ... } } 形式
            try:
                # 1. 候補を選択 (現在のアプリ名、またはデフォルト)
                target = data.get(self.active_app)
                if not target:
                    target = data.get("default")

                if not target: return

                # 2. 命令の種類に応じて実行
                action_type = target.get("_type", "key")
                if action_type == "key":
                    key = target.get("key")
                    if key:
                        if '+' in key: pyautogui.hotkey(*key.split('+'))
                        else: pyautogui.press(key)
                        _sync_potplayer_after_key()  # PotPlayerアクティブ時のみ時間を後持ち反映
                elif action_type == "relay":
                    # relay の場合は _type 以外のデータを全クライアントに配信
                    relay_data = target.copy()
                    if "_type" in relay_data: del relay_data["_type"]
                    emit('relay', relay_data, broadcast=True)
            except Exception as e:
                print(f"Smart Key Error: {e}")

        @self.socketio.on('server_exec')
        def handle_server_exec(data):
            action = data.get('action', '')
            try:
                if action == 'display_switch':
                    mode = data.get('mode', 'extend')
                    subprocess.run(['DisplaySwitch.exe', f'/{mode}'], shell=True)
                    self.log_msg.emit(f"画面切り替え: {mode}")
                    if callable(self.request_monitor_refresh):
                        try:
                            self.request_monitor_refresh()
                        except:
                            pass
                elif action == 'key':
                    key = data.get('key', '')
                    if key:
                        if '+' in key: pyautogui.hotkey(*key.split('+'))
                        else: pyautogui.press(key)
            except: pass

    def update_ui_clients(self):
        clients = list(self.connected_ips.values())
        
        # --- モニター中のアプリをデバイスリストに疑似追加 ---
        if self.active_app and "potplayer" in self.active_app.lower():
            start_time = getattr(self, '_monitor_start_time', '')
            clients.append({
                'ip': self.active_app,
                'info': 'monitor',
                'time': start_time
            })
            
        self.clients_updated.emit(clients)
        if callable(self.client_count_changed):
            try:
                self.client_count_changed(len(clients))
            except:
                pass

    def get_video_status(self):
        is_relay = False
        # レジストリに登録されたアプリがアクティブかどうか
        is_monitor = is_monitor_target(self.active_app)
        for client in self.connected_ips.values():
            if client['info'] == 'relay:video':
                is_relay = True
                break
        return is_relay, is_monitor

    def broadcast_monitor_status(self, count, sid=None):
        is_relay, is_monitor = self.get_video_status()
        payload = {
            'monitors': int(count), 
            'clients': len(self.connected_ips), 
            'version': VERSION,
            'video_relay_connected': is_relay,
            'video_monitor_active': is_monitor,
            'theme': COLOR_THEME  # カラーテーマを送信
        }

        # 状態が変化した場合はログに出力（Monitor）
        if not hasattr(self, '_last_monitor_state'): self._last_monitor_state = False
        if not hasattr(self, '_last_monitor_app'): self._last_monitor_app = "PotPlayer"
        
        if is_monitor != self._last_monitor_state:
            action_str = "接続" if is_monitor else "切断"
            if is_monitor:
                self._last_monitor_app = self.active_app
                self._monitor_start_time = time.strftime('%H:%M:%S')
            
            self.log_msg.emit(f"{action_str}: {self._last_monitor_app} [monitor]")
            self._last_monitor_state = is_monitor
            # モニター状態が変わったのでUIリストを更新
            self.update_ui_clients()

        try:
            if sid:
                self.socketio.emit('server_status', payload, to=sid)
            else:
                self.socketio.emit('server_status', payload)
        except:
            pass

    def start_server(self, port):
        if self.is_running: return
        self.port = port
        self.log_msg.emit(f"ポート {port} でサーバーを起動しています...")
        
        # SSL証明書のパス解決（EXEの隣を優先）
        base_dir = os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else __file__)
        cert = os.path.join(base_dir, 'cert.pem')
        key = os.path.join(base_dir, 'key.pem')
        
        # 外部になければ内蔵リソースを確認
        if not os.path.exists(cert): cert = resource_path('cert.pem')
        if not os.path.exists(key): key = resource_path('key.pem')

        if not os.path.exists(cert) or not os.path.exists(key):
            self.log_msg.emit("SSL 証明書ファイルが見つかりません。")
            return

        def run():
            try:
                self.is_running = True
                self.status_changed.emit(True)
                self.log_msg.emit(f"サーバー起動中: https://{socket.gethostname()}.local:{self.port}")
                self.socketio.run(self.app, host='0.0.0.0', port=self.port, 
                                 ssl_context=(cert, key), allow_unsafe_werkzeug=True)
            except Exception as e:
                self.log_msg.emit(f"サーバーエラー: {e}")
                self.stop_server()

        self.server_thread = threading.Thread(target=run, daemon=True)
        self.server_thread.start()

    def stop_server(self):
        if not self.is_running: return
        try:
            self.socketio.stop()
        except: pass
        self.is_running = False
        self.status_changed.emit(False)
        self.log_msg.emit("サーバー停止")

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

def monitor_watcher_thread(signal_emitter, should_watch, wake_event):
    global cached_monitor_count

    def wait_until_needed():
        while not should_watch():
            wake_event.wait(timeout=30)
            wake_event.clear()

    wait_until_needed()
    cached_monitor_count = get_monitor_count()
    signal_emitter.emit(cached_monitor_count)

    pythoncom.CoInitialize()
    try:
        c = wmi.WMI(namespace="root\\wmi")
        creation_watcher = c.watch_for(notification_type="Creation", wmi_class="WmiMonitorDescriptorMethods")
        deletion_watcher = c.watch_for(notification_type="Deletion", wmi_class="WmiMonitorDescriptorMethods")

        while True:
            wait_until_needed()
            try:
                creation_watcher(timeout_ms=2000)
            except wmi.x_wmi_timed_out:
                try:
                    deletion_watcher(timeout_ms=500)
                except wmi.x_wmi_timed_out:
                    pass

            if not should_watch():
                continue
            new_count = get_monitor_count()
            if new_count != cached_monitor_count:
                cached_monitor_count = new_count
                signal_emitter.emit(cached_monitor_count)
    except:
        while True:
            wait_until_needed()
            time.sleep(5)
            if not should_watch():
                continue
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
        self.config = load_config()
        
        # config.jsonが存在しない場合はこの時点でデフォルト値で保存する
        if not os.path.exists(CONFIG_FILE):
            save_config(self.config)
        
        self.server = ServerManager()
        self.monitor_wake_event = threading.Event()
        self.monitor_wake_event.set()
        self.server.client_count_changed = self.on_client_count_changed
        self.server.request_monitor_refresh = self.request_monitor_refresh
        
        # 登録フラグがFalseまたは存在しない場合のみファイアウォール登録処理を実行
        if not self.config.get("firewall_registered", False):
            if register_self_to_firewall(log_callback=lambda msg: self.server.log_msg.emit(msg)):
                self.config["firewall_registered"] = True
                save_config(self.config)

        # スタートアップタスクが登録済みの場合、パスが変わっていれば再登録する
        if getattr(sys, 'frozen', False):
            registered_path = is_task_registered()
            if registered_path:
                current_path = os.path.abspath(sys.executable)
                if isinstance(registered_path, str) and registered_path.lower() != current_path.lower():
                    self.server.log_msg.emit("実行パスの変更を検知。自動起動タスクを更新します。")
                    unregister_startup_task()
                    register_startup_task(log_callback=lambda msg: self.server.log_msg.emit(msg))

        self.setWindowTitle("Mouse Server")
        self.setWindowIcon(get_app_icon())
        self.setMinimumSize(450, 650)
        self.setup_ui()
        self.setup_tray()
        self.setup_connections()
        self._monitor_window_visible = self.isVisible()
        self._connected_client_count = 0
        self._monitor_refresh_inflight = False

        self.update_monitor_info(1)
        threading.Thread(
            target=monitor_watcher_thread,
            args=(self.server.monitor_updated, self.should_watch_monitors, self.monitor_wake_event),
            daemon=True
        ).start()
        self.refresh_monitor_watch_state()
        # 初回起動は設定されたポートを使用
        QTimer.singleShot(100, self.toggle_server)

        self.last_app = ""

        # アクティブアプリ監視タイマー
        self.app_timer = QTimer(self)
        self.app_timer.timeout.connect(self.update_active_app)
        self.app_timer.start(1000) # 1秒ごとに更新

    def update_active_app(self):
        try:
            hwnd = ctypes.windll.user32.GetForegroundWindow()
            if not hwnd:
                if hasattr(self, 'current_app_exe_label'):
                    self.current_app_exe_label.setText("(なし)")
                return

            pid = ctypes.c_ulong()
            ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            
            # プロセスハンドルを取得
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            h_process = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            
            if h_process:
                try:
                    buf_size = ctypes.c_ulong(1024)
                    buf = ctypes.create_unicode_buffer(buf_size.value)
                    if ctypes.windll.kernel32.QueryFullProcessImageNameW(h_process, 0, buf, ctypes.byref(buf_size)):
                        full_path = buf.value
                        app_name = os.path.basename(full_path)
                    else:
                        app_name = "取得失敗"
                finally:
                    ctypes.windll.kernel32.CloseHandle(h_process)
            else:
                app_name = "アクセス拒否"
            
            # ログ画面内の個別表示を更新
            if hasattr(self, 'current_app_exe_label'):
                self.current_app_exe_label.setText(app_name)
            
            # サーバー側（ServerManager）にも現在のアプリ名を同期
            self.server.active_app = app_name
            
            # --- ログ記録等の条件チェック ---
            # アプリ名が前回と違う場合
            if app_name != self.last_app:
                if hasattr(self, 'app_log_checkbox') and self.app_log_checkbox.isChecked():
                    timestamp = time.strftime("%H:%M:%S")
                    msg = f"[{timestamp}] {app_name}"
                    cursor = self.app_log.textCursor()
                    cursor.movePosition(QTextCursor.Start)
                    cursor.insertText(msg + "\n")
                self.last_app = app_name
                # アクティブアプリが変わったことで PotPlayer (ローカルリレー) の状態が変わった可能性があるのでステータスを送信
                self.server.broadcast_monitor_status(cached_monitor_count)

                # --- 例外機能: ビデオモニター 時間同期（切り替え時の1回だけ送信） ---
                if is_monitor_target(app_name):
                    try:
                        import threading
                        def _initial_monitor_sync():
                            # 最大3秒間、メディアが読み込まれるまでリトライ
                            for _ in range(30):
                                time.sleep(0.1)
                                monitor_data = get_monitor_data(app_name)
                                if monitor_data:
                                    c, t, p = monitor_data
                                    # メディアが読み込まれていれば送信
                                    if t > 0:
                                        self.server.socketio.emit('relay', {
                                            'type': 'video_time_update',
                                            'currentTime': c / 1000.0,
                                            'duration': t / 1000.0,
                                            'isPlaying': p,
                                            'playbackRate': 1.0
                                        })
                                        break
                        threading.Thread(target=_initial_monitor_sync, daemon=True).start()
                    except Exception:
                        pass

        except Exception:
            if hasattr(self, 'current_app_exe_label'):
                self.current_app_exe_label.setText("エラー")

    def setup_ui(self):
        self.setStyleSheet("""
            QMainWindow { background-color: #f5f7fa; }
            QTabWidget::pane { border: none; background: #ffffff; border-radius: 15px; }
            QTabBar::tab { background: #edf2f7; color: #718096; padding: 12px 25px; border-top-left-radius: 10px; border-top-right-radius: 10px; margin-right: 2px; font-weight: bold; }
            QTabBar::tab:selected { background: #ffffff; color: #007bff; border-bottom: 3px solid #007bff; }
            QLabel { color: #333; font-family: 'Segoe UI', sans-serif; }
            QPushButton { 
                border-radius: 8px; font-weight: bold; padding: 10px; 
                border: none; background-color: #e0e6ed; color: #444;
            }
            QPushButton:hover { background-color: #d1d9e6; }
            QPushButton#btnPrimary { background-color: #007bff; color: white; }
            QPushButton#btnPrimary:hover { background-color: #0056b3; }
            QPushButton#btnStop { background-color: #ff4757; color: white; }
            QPushButton#btnExit { background-color: #ff4757; color: white; }
            QPushButton#btnExit:hover { background-color: #e84118; }
            QLineEdit { 
                padding: 8px; border: 2px solid #e0e6ed; border-radius: 8px; 
                background: white; selection-background-color: #007bff;
            }
            QLineEdit:disabled { background-color: #f7fafc; color: #a0aec0; }
            QLineEdit[error="true"] { border: 2px solid #ff4757; }
            
            QPushButton:disabled { background-color: #a0aec0; color: #f7fafc; }
            
            QFrame#card { background: white; border-radius: 12px; border: 1px solid #edf2f7; }

            /* モダンなスクロールバー */
            QScrollBar:vertical {
                border: none; background: transparent; width: 8px; margin: 0px;
            }
            QScrollBar::handle:vertical {
                background: #cbd5e0; min-height: 20px; border-radius: 4px;
            }
            QScrollBar::handle:vertical:hover {
                background: #a0aec0;
            }
            QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
                height: 0px;
            }
        """)

        central = QWidget()
        self.setCentralWidget(central)
        root_layout = QVBoxLayout(central)
        root_layout.setContentsMargins(8, 8, 8, 8) # マージンを大幅に削減

        container = QWidget()
        container.setObjectName("mainContainer")
        layout = QVBoxLayout(container)
        layout.setContentsMargins(5, 5, 5, 5) # 内側のマージンも削減
        root_layout.addWidget(container)

        self.tabs = QTabWidget()
        layout.addWidget(self.tabs)

        # --- ダッシュボードタブ ---
        self.tab_dash = QWidget()
        dash_layout = QVBoxLayout(self.tab_dash)
        dash_layout.setContentsMargins(18, 18, 18, 18) # 内部にゆとりを追加

        header = QHBoxLayout()
        admin_label = QLabel("ADMIN" if is_admin() else "USER")
        admin_label.setStyleSheet(f"background: {'#ff4757' if is_admin() else '#48c0b0'}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: bold;")
        version_label = QLabel(f"v{VERSION}")
        version_label.setStyleSheet("color: #a0aec0; font-size: 12px;")
        header.addWidget(admin_label)
        header.addStretch()
        header.addWidget(version_label)
        dash_layout.addLayout(header)

        title = QLabel("Mouse Server")
        title.setStyleSheet("font-size: 24px; font-weight: 800; color: #1a202c; margin-top: 10px; margin-bottom: 20px;")
        dash_layout.addWidget(title)

        port_card = QFrame()
        port_card.setObjectName("card")
        port_layout = QHBoxLayout(port_card)
        port_layout.addWidget(QLabel("ポート番号:"))
        self.port_input = QLineEdit(str(self.config['port']))
        self.port_input.setFixedWidth(80)
        self.port_input.setAlignment(Qt.AlignCenter)
        self.port_input.setValidator(QIntValidator(1, 65535))
        self.port_input.textChanged.connect(self.validate_port)
        port_layout.addWidget(self.port_input)
        port_layout.addStretch()
        
        self.btn_default_port = QPushButton("デフォルト")
        self.btn_default_port.setFixedWidth(80)
        self.btn_default_port.clicked.connect(self.reset_default_port)
        port_layout.addWidget(self.btn_default_port)
        
        self.btn_toggle = QPushButton("サーバー起動")
        self.btn_toggle.setObjectName("btnPrimary")
        self.btn_toggle.setFixedWidth(120)
        port_layout.addWidget(self.btn_toggle)
        dash_layout.addWidget(port_card)

        self.url_card = QFrame()
        self.url_card.setObjectName("card")
        url_layout = QVBoxLayout(self.url_card)
        self.url_text = QLabel("---")
        self.url_text.setStyleSheet("font-size: 14px; font-weight: bold; color: #007bff; border: 1px dashed #007bff; padding: 10px; border-radius: 5px;")
        self.url_text.setAlignment(Qt.AlignCenter)
        btn_copy = QPushButton("URLをコピー")
        url_layout.addWidget(self.url_text)
        url_layout.addWidget(btn_copy)
        dash_layout.addWidget(self.url_card)
        btn_copy.clicked.connect(self.copy_url)

        status_grid = QHBoxLayout()
        self.card_clients = self.create_status_card("接続中", "0")
        self.card_monitors = self.create_status_card("モニター", "1")
        status_grid.addWidget(self.card_clients)
        status_grid.addWidget(self.card_monitors)
        dash_layout.addLayout(status_grid)

        # (Active App card was here, now moved to separate tab)

        client_card = QFrame()
        client_card.setObjectName("card")
        client_layout = QVBoxLayout(client_card)
        
        client_title = QLabel("接続/監視中のデバイス")
        client_title.setStyleSheet("font-weight: bold; color: #4a5568;")
        client_layout.addWidget(client_title)

        self.client_list = QLabel("なし")
        self.client_list.setStyleSheet("color: #718096; font-size: 12px;")
        client_layout.addWidget(self.client_list)
        dash_layout.addWidget(client_card)
        
        # --- 自動起動設定カード ---
        startup_card = QFrame()
        startup_card.setObjectName("card")
        startup_layout = QHBoxLayout(startup_card)
        
        self.chk_autostart = QCheckBox("ログオン時に管理者権限で自動起動")
        self.chk_autostart.setStyleSheet("font-weight: bold; color: #4a5568;")
        
        # EXEビルド時のみ有効
        is_frozen = getattr(sys, 'frozen', False)
        self.chk_autostart.setEnabled(is_frozen)
        if is_frozen:
            self.chk_autostart.setChecked(bool(is_task_registered()))
            self.chk_autostart.setToolTip("タスクスケジューラにログオン時の自動起動タスクを登録・解除します")
        else:
            self.chk_autostart.setToolTip("この機能はEXEビルド版でのみ使用できます")
        
        self.chk_autostart.toggled.connect(self.on_autostart_toggled)
        startup_layout.addWidget(self.chk_autostart)
        startup_layout.addStretch()
        dash_layout.addWidget(startup_card)

        dash_layout.addStretch()

        self.btn_exit = QPushButton("アプリを完全に終了")
        self.btn_exit.setObjectName("btnExit")
        self.btn_exit.clicked.connect(QApplication.instance().quit)
        dash_layout.addWidget(self.btn_exit)

        # --- ログタブ (2番目) ---
        self.tab_log = QWidget()
        log_tab_layout = QVBoxLayout(self.tab_log)
        log_tab_layout.setContentsMargins(12, 12, 12, 12)
        
        self.log_area = QTextEdit()
        self.log_area.setReadOnly(True)
        self.log_area.setStyleSheet("""
            QTextEdit {
                background-color: #f8fafc; 
                color: #2d3748; 
                border: 1px solid #e2e8f0;
                border-radius: 10px; 
                padding: 10px;
                font-family: 'Consolas', 'Courier New', monospace;
                font-size: 11px;
                line-height: 1.4;
            }
        """)
        log_tab_layout.addWidget(self.log_area)

        # --- アクティブアプリログタブ (3番目) ---
        self.tab_app_monitor = QWidget()
        app_monitor_layout = QVBoxLayout(self.tab_app_monitor)
        app_monitor_layout.setContentsMargins(18, 18, 18, 18)

        app_header = QHBoxLayout()
        app_title = QLabel("アクティブアプリ")
        app_title.setStyleSheet("font-size: 20px; font-weight: 800; color: #1a202c;")
        app_header.addWidget(app_title)
        
        self.app_log_checkbox = QCheckBox("ログを記録する")
        self.app_log_checkbox.setStyleSheet("font-weight: bold; color: #4a5568;")
        app_header.addStretch()
        app_header.addWidget(self.app_log_checkbox)
        
        app_monitor_layout.addLayout(app_header)

        # 現在のアクティブexeを表示するカード
        curr_exe_card = QFrame()
        curr_exe_card.setObjectName("card")
        curr_exe_card.setFixedHeight(50)
        curr_exe_layout = QHBoxLayout(curr_exe_card)
        curr_exe_layout.addWidget(QLabel("現在:"))
        self.current_app_exe_label = QLabel("検出中...")
        self.current_app_exe_label.setStyleSheet("font-weight: bold; color: #007bff; font-size: 14px;")
        curr_exe_layout.addWidget(self.current_app_exe_label)
        curr_exe_layout.addStretch()
        app_monitor_layout.addWidget(curr_exe_card)

        log_card = QFrame()
        log_card.setObjectName("card")
        log_layout = QVBoxLayout(log_card)
        
        self.app_log = QTextEdit()
        self.app_log.setReadOnly(True)
        # 2番目のログタブとスタイルを統一
        self.app_log.setStyleSheet("""
            QTextEdit {
                border: none; 
                background: #f8fafc; 
                padding: 10px;
                font-family: 'Consolas', 'Courier New', monospace;
                font-size: 11px;
                line-height: 1.4;
                color: #4a5568;
            }
        """)
        log_layout.addWidget(self.app_log)
        app_monitor_layout.addWidget(log_card)

        # --- リファレンスタブ ---
        self.tab_info = QWidget()
        info_layout = QVBoxLayout(self.tab_info)
        info_layout.setContentsMargins(12, 12, 12, 12)
        
        info_label = QLabel("■ モジュール別キーアサイン一覧")
        info_label.setStyleSheet("font-weight: bold; color: #4a5568; margin-bottom: 5px;")
        
        self.ref_browser = QTextBrowser()
        self.ref_browser.setOpenExternalLinks(True)
        self.ref_browser.setStyleSheet("""
            QTextBrowser {
                background: #ffffff; 
                border: 1px solid #e2e8f0;
                border-radius: 12px;
            }
        """)
        
        info_layout.addWidget(info_label)
        info_layout.addWidget(self.ref_browser)

        self.tabs.addTab(self.tab_dash, "ダッシュボード")
        self.tabs.addTab(self.tab_log, "ログ")
        self.tabs.addTab(self.tab_app_monitor, "アクティブ")
        self.tabs.addTab(self.tab_info, "キーアサイン")

        # 初回解析
        self.update_reference()

    def update_reference(self):
        # 1列目（ボタン名）の幅を指定（調整したい場合はここを変更）
        label_col_width = 100
        
        import re
        try:
            modules_dir = get_modules_dir()
            if not os.path.exists(modules_dir):
                self.ref_browser.setHtml("<h3>エラー: モジュールディレクトリが見つかりません</h3>")
                return

            js_files = [f for f in os.listdir(modules_dir) if f.endswith('.js')]
            modules_data = []
            
            for js_name in js_files:
                path = os.path.join(modules_dir, js_name)
                with open(path, 'r', encoding='utf-8') as f:
                    content = f.read()
                
                order_match = re.search(r'order:\s*(\d+)', content)
                order_num = int(order_match.group(1)) if order_match else 999
                modules_data.append({'name': js_name, 'order': order_num, 'content': content})

            modules_data.sort(key=lambda x: x['order'])

            # HTML生成
            html = f"""
            <style>
                body {{ font-family: 'Segoe UI', sans-serif; background-color: #ffffff; padding: 0; margin: 0; color: #1e293b; }}
                .module-card {{ margin-bottom: 15px; width: 100%; }}
                .module-header {{ background-color: #334155; padding: 6px 12px; font-weight: bold; color: #ffffff; font-size: 14px; }}
                .button-table {{ width: 100%; border-collapse: collapse; table-layout: fixed; }}
                .button-label-col {{ padding: 2px 12px; font-weight: 700; color: #000000; vertical-align: top; border: none; }}
                .action-details-col {{ padding: 2px 12px; font-size: 12px; line-height: 1.2; color: #334155; vertical-align: top; border: none; }}
                .command-tag {{ color: #0284c7; font-weight: 600; font-family: 'Consolas', monospace; }}
                .app-name {{ 
                    font-weight: bold; 
                    color: #334155; 
                    background-color: #cbd2dd; 
                    font-size: 11px;
                }}
                .param {{ color: #64748b; font-size: 11px; }}
            </style>
            """

            for mod in modules_data:
                html += f'<div class="module-card">'
                html += f'<div class="module-header">● {mod["name"]}</div>'
                html += f'<table class="button-table" width="100%">'
                
                pattern = r'createButton\(\s*(.*?)\s*,\s*(null|\(\)\s*=>\s*api\.socket\.emit\(\s*["\'](.*?)["\']\s*,\s*(.*?)\))\s*,\s*(.*?)\s*\)'
                for i, match in enumerate(re.finditer(pattern, mod['content'], re.DOTALL)):
                    label_expr = match.group(1).strip()
                    options_raw = match.group(5)
                    is_lp_disabled = 'disableLongPress: true' in options_raw or 'disable: true' in options_raw

                    if label_expr.startswith(("'", '"')) and label_expr.endswith(("'", '"')):
                        label = label_expr[1:-1]
                    else:
                        label = label_expr

                    display_label = label if '<svg' not in label and not label.startswith("icon.") else "[ICON]"
                    if is_lp_disabled:
                        display_label = f"<u>{display_label}</u>"
                    emit_type = match.group(3) or ""
                    raw_data = (match.group(4) or "").strip()
                    
                    params = []
                    kv_pairs = re.findall(r'(\w+)\s*:\s*(["\'].*?["\']|\d+|true|false)', raw_data)
                    action_val = ""
                    for k, v in kv_pairs:
                        v = v.strip("'").strip('"')
                        if k in ["action", "key"]: action_val = v
                        elif k not in ["type", "_type"]: params.append(f'<span class="param">{k}:{v}</span>')

                    hold_key_match = re.search(r'holdKey\s*:\s*["\'](.*?)["\']', options_raw)
                    if hold_key_match:
                        emit_type = "hold_key"
                        action_val = hold_key_match.group(1)

                    param_str = f" [{', '.join(params)}]" if params else ""

                    action_html = ""
                    if emit_type == "smart_key":
                        smart_parts = []
                        inner_matches = re.findall(r'["\'](.*?)["\']\s*:\s*\{(.*?)\}', raw_data, re.DOTALL)
                        for app, config in inner_matches:
                            c_kv = re.findall(r'(\w+)\s*:\s*(["\'].*?["\']|\d+|true|false)', config)
                            c_act = ""
                            c_params = []
                            is_relay = "_type: 'relay'" in config or '_type: "relay"' in config
                            for ck, cv in c_kv:
                                cv = cv.strip("'").strip('"')
                                if ck in ["action", "key"]: c_act = cv
                                elif ck not in ["type", "_type"]: c_params.append(f'<span class="param">{ck}:{cv}</span>')
                            c_param_str = f"[{', '.join(c_params)}]" if c_params else ""
                            cmd_prefix = '<span class="command-tag">command: </span>' if is_relay else ""
                            smart_parts.append(f'<span class="app-name">{app}</span> {cmd_prefix}{c_act}{c_param_str}')
                        action_html = "<br>".join(smart_parts)
                    elif emit_type == "hold_key":
                        action_html = f'<span class="command-tag">hold: </span>{action_val}'
                    else:
                        is_relay = emit_type == 'relay'
                        cmd_prefix = '<span class="command-tag">command: </span>' if is_relay else ""
                        action_html = f"{cmd_prefix}{action_val}{param_str}"

                    # 背景色を濃くしてシマシマを強調 (#f1f5f9)
                    bg_color = "#f1f5f9" if i % 2 == 1 else "#ffffff"
                    html += f'<tr><td bgcolor="{bg_color}" class="button-label-col" width="{label_col_width}">{display_label}</td><td bgcolor="{bg_color}" class="action-details-col">{action_html}</td></tr>'
                
                html += '</table></div>'
            
            self.ref_browser.setHtml(html)

            self.ref_browser.setHtml(html)

        except Exception as e:
            self.ref_browser.setHtml(f"<h3>解析エラー</h3><p>{str(e)}</p>")

        self.btn_toggle.clicked.connect(self.toggle_server)

    def setup_tray(self):
        self.tray_icon = QSystemTrayIcon(self)
        self.update_tray_icon('none')
        
        tray_menu = QMenu()
        version_action = QAction(f"Mouse Server v{VERSION}", self)
        version_action.setEnabled(False)
        tray_menu.addAction(version_action)
        tray_menu.addSeparator()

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

    def should_watch_monitors(self):
        return self._monitor_window_visible or self._connected_client_count > 0

    def refresh_monitor_watch_state(self):
        self.monitor_wake_event.set()

    def on_client_count_changed(self, count):
        self._connected_client_count = count
        self.refresh_monitor_watch_state()

    def request_monitor_refresh(self):
        self.refresh_monitor_watch_state()
        if self._monitor_refresh_inflight:
            return
        self._monitor_refresh_inflight = True

        def refresh_worker():
            global cached_monitor_count
            try:
                for _ in range(6):
                    time.sleep(0.4)
                    new_count = get_monitor_count()
                    if new_count != cached_monitor_count:
                        cached_monitor_count = new_count
                        self.server.monitor_updated.emit(cached_monitor_count)
                        break
            finally:
                self._monitor_refresh_inflight = False

        threading.Thread(target=refresh_worker, daemon=True).start()

    def showEvent(self, event):
        super().showEvent(event)
        self._monitor_window_visible = True
        self.refresh_monitor_watch_state()

    def hideEvent(self, event):
        super().hideEvent(event)
        self._monitor_window_visible = False
        self.refresh_monitor_watch_state()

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

    def reset_default_port(self):
        self.port_input.setText("5000")

    def toggle_server(self):
        if self.server.is_running:
            # サーバー起動中にボタンが押された＝「設定を保存して終了」
            try:
                port = int(self.port_input.text())
                if 1 <= port <= 65535:
                    self.config['port'] = port
                    save_config(self.config)
            except: pass
            QApplication.instance().quit()
        else:
            # サーバー停止中にボタンが押された＝「サーバー起動」
            try:
                port = int(self.port_input.text())
                if not (1 <= port <= 65535):
                    self.append_log("ポート範囲エラー: 1-65535")
                    return
                
                self.config['port'] = port
                save_config(self.config)
                self.server.start_server(port)
            except:
                self.append_log("無効なポートです")

    def on_status_changed(self, running):
        if running:
            self.btn_toggle.setText("設定を保存して終了")
            self.btn_toggle.setObjectName("btnPrimary")
            self.url_text.setText(f"https://{socket.gethostname()}.local:{self.server.port}")
        else:
            self.btn_toggle.setText("サーバー起動")
            self.btn_toggle.setObjectName("btnPrimary")
            self.url_text.setText("---")
        # ポート入力は常に有効（次回保存用）
        self.port_input.setEnabled(True)
        self.btn_toggle.setStyle(self.btn_toggle.style())
        self.validate_port() # 状態更新

    def validate_port(self):
        text = self.port_input.text()
        is_valid = False
        try:
            port = int(text)
            if 1 <= port <= 65535:
                is_valid = True
        except: pass
        
        self.btn_toggle.setEnabled(is_valid)
        self.port_input.setProperty("error", not is_valid)
        self.port_input.style().unpolish(self.port_input)
        self.port_input.style().polish(self.port_input)

    def update_client_list(self, clients):
        self.card_clients.value_label.setText(str(len(clients)))
        
        # 接続状況に応じたアイコン色の更新
        types = [c['info'] for c in clients]
        has_controller = 'controller' in types
        
        # リレーまたはモニターのいずれかがあるか確認
        is_relay, is_monitor = self.server.get_video_status()
        has_video = is_relay or is_monitor
        
        if has_controller and has_video: 
            self.update_tray_icon('mixed')
        elif has_video: 
            self.update_tray_icon('relay')
        elif has_controller: 
            self.update_tray_icon('connected')
        else: 
            self.update_tray_icon('none')

        if not clients:
            self.client_list.setText("なし")
            return
        
        lines = []
        for c in clients:
            lines.append(f"• {c['ip']}  [{c['info']}]  ({c['time']})")
        self.client_list.setText("\n".join(lines))

    def update_tray_icon(self, state):
        color_code = COLOR_THEME.get(state, COLOR_THEME['none'])
        mask_path = get_tray_mask_path()
        line_path = get_tray_line_path()
        if not mask_path:
            pixmap = QPixmap(32, 32)
            pixmap.fill(QColor(color_code))
            self.tray_icon.setIcon(QIcon(pixmap))
            return

        mask_image = QImage(mask_path)
        if mask_image.isNull():
            pixmap = QPixmap(32, 32)
            pixmap.fill(QColor(color_code))
            self.tray_icon.setIcon(QIcon(pixmap))
            return

        mask_image = mask_image.scaled(32, 32, Qt.KeepAspectRatio, Qt.SmoothTransformation)
        alpha_image = QImage(mask_image.size(), QImage.Format_ARGB32)
        alpha_image.fill(Qt.transparent)
        for y in range(mask_image.height()):
            for x in range(mask_image.width()):
                pixel = mask_image.pixelColor(x, y)
                # 白いほど不透明、黒いほど透明として扱う
                alpha = max(pixel.red(), pixel.green(), pixel.blue())
                alpha_image.setPixelColor(x, y, QColor(255, 255, 255, alpha))

        result = QPixmap(mask_image.size())
        result.fill(Qt.transparent)

        painter = QPainter(result)
        painter.fillRect(result.rect(), QColor(color_code))
        painter.setCompositionMode(QPainter.CompositionMode_DestinationIn)
        painter.drawImage(0, 0, alpha_image)

        if line_path:
            line_image = QImage(line_path)
            if not line_image.isNull():
                line_image = line_image.scaled(result.width(), result.height(), Qt.KeepAspectRatio, Qt.SmoothTransformation)
                x = (result.width() - line_image.width()) // 2
                y = (result.height() - line_image.height()) // 2
                painter.setCompositionMode(QPainter.CompositionMode_SourceOver)
                painter.drawImage(x, y, line_image)
        painter.end()

        self.tray_icon.setIcon(QIcon(result))

    def update_monitor_info(self, count):
        self.card_monitors.value_label.setText(str(count))
        self.append_log(f"モニター数変更: {count}")

    def copy_url(self):
        url = self.url_text.text()
        if url != "---":
            QApplication.clipboard().setText(url)
            self.append_log("URLをコピーしました")

    def on_autostart_toggled(self, checked):
        """自動起動チェックボックスのON/OFFに応じてタスクスケジューラを操作する"""
        log = lambda msg: self.server.log_msg.emit(msg)
        if checked:
            success = register_startup_task(log_callback=log)
        else:
            success = unregister_startup_task(log_callback=log)
        
        # 失敗した場合はチェック状態を元に戻す（シグナルの再帰を防ぐためブロック）
        if not success:
            self.chk_autostart.blockSignals(True)
            self.chk_autostart.setChecked(not checked)
            self.chk_autostart.blockSignals(False)


    def append_log(self, text):
        timestamp = time.strftime('%H:%M:%S')
        msg = f"[{timestamp}] {text}"
        # 先頭に挿入
        cursor = self.log_area.textCursor()
        cursor.movePosition(QTextCursor.Start)
        cursor.insertText(msg + "\n")

    def closeEvent(self, event):
        if self.tray_icon.isVisible():
            self.hide()
            event.ignore()

if __name__ == '__main__':
    qt_app = QApplication(sys.argv)
    qt_app.setWindowIcon(get_app_icon())
    qt_app.setQuitOnLastWindowClosed(False)
    window = MainWindow()
    # 起動時にはウィンドウを表示せず常駐させる
    # window.show() 
    sys.exit(qt_app.exec())
