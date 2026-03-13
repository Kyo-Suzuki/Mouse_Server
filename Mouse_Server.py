import logging
from flask import Flask, render_template, request, jsonify, make_response, send_from_directory
from flask_socketio import SocketIO, emit
import ctypes
import pyautogui
import pyperclip
from ctypes import wintypes
import os
import sys
import time
import pythoncom
import wmi
import threading

import json

# ==========================================
# 設定
# ==========================================
# PyInstaller化時のリソースパス解決ヘルパー
def resource_path(relative_path):
    """ Get absolute path to resource, works for dev and for PyInstaller """
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath("."), relative_path)

# バージョン情報を外部JSONから読み込み
def load_version():
    try:
        with open(resource_path('version.json'), 'r') as f:
            return json.load(f).get('version', '0.0.0')
    except Exception:
        return "0.0.0"

VERSION = load_version()
PORT = 5000  # ポート番号が衝突する場合はここを変更してください
SCROLL_MULTIPLIER = 3  # スクロール係数 (大きいほど速い)
SCROLL_CLAMP_MAX = 60  # 1回のスクロールの最大量 (安全装置)
# ==========================================

# Flask/Werkzeugの内部エラーログを抑制
import werkzeug.serving
def dummy_log_error(self, *args, **kwargs): pass
werkzeug.serving.WSGIRequestHandler.log_error = dummy_log_error

log = logging.getLogger('werkzeug')
log.setLevel(logging.CRITICAL)

# 修正: テンプレートと静的ファイルのパスを明示的に指定
app = Flask(__name__, 
            template_folder=resource_path('templates'), 
            static_folder=resource_path('static'))
app.config['SECRET_KEY'] = 'secret!'
# 徹底的にログを抑え、WebSocketに絞る
socketio = SocketIO(app, 
                    async_mode='threading', 
                    cors_allowed_origins='*',
                    transports=['websocket', 'polling'], # WebSocket優先、ポーリングも許可
                    ping_timeout=20, # 余裕を持たせる
                    ping_interval=25,
                    max_http_buffer_size=100000000)

# --- Windows API (Ultra Fast Mouse & Click) ---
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

# Constants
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

import wmi
import threading

def get_monitor_count():
    """WMI (root/wmi) を使用してモニター数を取得する"""
    try:
        # COMの初期化（スレッド内実行用）
        pythoncom.CoInitialize()
        c = wmi.WMI(namespace="root\\wmi")
        return len(c.WmiMonitorDescriptorMethods())
    except Exception as e:
        print(f" [!] WMI Monitor check error: {e}")
        return 1
    finally:
        pythoncom.CoUninitialize()

def monitor_watcher_thread():
    """モニターの抜き差しを監視するスレッド"""
    # メインスレッドとは別のCOM初期化が必要
    pythoncom.CoInitialize()
    try:
        c = wmi.WMI(namespace="root\\wmi")
        # 作成イベント
        creation_watcher = c.watch_for(
            notification_type="Creation",
            wmi_class="WmiMonitorDescriptorMethods"
        )
        # 削除イベント
        deletion_watcher = c.watch_for(
            notification_type="Deletion",
            wmi_class="WmiMonitorDescriptorMethods"
        )

        print(" [+] Monitor watcher started (WMI event-driven)")

        while True:
            # どちらかのイベントを待つ
            # 簡略化のため、変化があれば最新数を取得して通知
            # (watch_forはブロックするので、実際にはポーリング風にフラグチェックするか
            #  タイムアウト付きで待つのが望ましいが、ここではイベント契機で即通知)
            try:
                # タイムアウト付きで監視（1秒）
                creation_watcher(timeout_ms=1000)
            except wmi.x_wmi_timed_out:
                try:
                    deletion_watcher(timeout_ms=100)
                except wmi.x_wmi_timed_out:
                    continue
            
            # 変化があった場合
            global cached_monitor_count
            cached_monitor_count = get_monitor_count()
            print(f" [!] Monitor change detected: {cached_monitor_count}")
            socketio.emit('server_status', {
                'clients': connected_clients,
                'monitors': cached_monitor_count
            })
    except Exception as e:
        print(f" [!] Watcher thread error: {e}")
    finally:
        pythoncom.CoUninitialize()

# スレッドを開始
threading.Thread(target=monitor_watcher_thread, daemon=True).start()

# モジュール一覧を返すAPI
@app.route('/api/modules')
def list_modules():
    modules_dir = os.path.join(app.static_folder, 'modules')
    if not os.path.exists(modules_dir):
        return jsonify([])
    files = [f for f in os.listdir(modules_dir) if f.endswith('.js')]
    return jsonify(files)

@app.route('/sw.js')
def serve_sw():
    # sw.jsをテンプレートとしてレンダリングし、バージョンを注入する
    response = make_response(render_template('sw.js', version=VERSION))
    response.headers['Content-Type'] = 'application/javascript'
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate' # SW自体はキャッシュさせない
    return response

@app.route('/static/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)

@app.route('/api/status')
def status():
    """現在の接続数とモニター数を返す"""
    return jsonify({
        'clients': connected_clients,
        'monitors': cached_monitor_count,
        'version': VERSION
    })

@app.route('/manifest.json')
def serve_manifest():
    response = make_response(send_from_directory('static', 'manifest.json', mimetype='application/json'))
    return response

@app.route('/')
def index():
    return render_template('index.html', version=VERSION)

@socketio.on('move')
def handle_move(data):
    try:
        dx, dy = int(data.get('dx', 0)), int(data.get('dy', 0))
        if dx != 0 or dy != 0:
            fast_move_relative(dx, dy)
    except Exception as e:
        print(f"Move Error: {e}")

@socketio.on('mouse_down')
def handle_mouse_down(data):
    try:
        button = data.get('button', 'left')
        flag = MOUSEEVENTF_LEFTDOWN if button == 'left' else MOUSEEVENTF_RIGHTDOWN
        ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
        print(f"MouseDown: {button}")
    except Exception as e:
        print(f"MouseDown Error: {e}")

@socketio.on('mouse_up')
def handle_mouse_up(data):
    try:
        button = data.get('button', 'left')
        flag = MOUSEEVENTF_LEFTUP if button == 'left' else MOUSEEVENTF_RIGHTUP
        ctypes.windll.user32.mouse_event(flag, 0, 0, 0, 0)
        print(f"MouseUp: {button}")
    except Exception as e:
        print(f"MouseUp Error: {e}")

@socketio.on('click')
def handle_click(data):
    try:
        button = data.get('button', 'left')
        double = data.get('double', False)
        
        down_flag = MOUSEEVENTF_LEFTDOWN
        up_flag = MOUSEEVENTF_LEFTUP
        if button == 'right':
            down_flag = MOUSEEVENTF_RIGHTDOWN
            up_flag = MOUSEEVENTF_RIGHTUP
        elif button == 'middle':
            down_flag = MOUSEEVENTF_MIDDLEDOWN
            up_flag = MOUSEEVENTF_MIDDLEUP
        
        ctypes.windll.user32.mouse_event(down_flag, 0, 0, 0, 0)
        ctypes.windll.user32.mouse_event(up_flag, 0, 0, 0, 0)
        if double:
            time.sleep(0.01) # 短い間隔
            ctypes.windll.user32.mouse_event(down_flag, 0, 0, 0, 0)
            ctypes.windll.user32.mouse_event(up_flag, 0, 0, 0, 0)
        print(f"FastClick: {button} {'double' if double else 'single'}")
    except Exception as e:
        print(f"Click Error: {e}")

@socketio.on('scroll')
def handle_scroll(data):
    try:
        dy = int(data.get('dy', 0))
        if dy != 0:
            # 最大速度のキャップ
            limit = SCROLL_CLAMP_MAX
            clamped = max(-limit, min(limit, dy))
            amount = clamped * SCROLL_MULTIPLIER
            ctypes.windll.user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, amount, 0)
    except Exception as e:
        print(f"Scroll Error: {e}")

@socketio.on('text')
def handle_text(data):
    try:
        text = data.get('text', '')
        if text:
            # pyautogui.write()はASCIIのみ対応のため、
            # クリップボード経由で貼り付ける（日本語等も正常に動作）
            pyperclip.copy(text)
            pyautogui.hotkey('ctrl', 'v')
            print(f"Pasted: {text}")
    except Exception as e:
        print(f"Text Error: {e}")

@socketio.on('key')
def handle_key(data):
    try:
        key = data.get('key', '')
        if key:
            if '+' in key:
                pyautogui.hotkey(*key.split('+'))
            else:
                pyautogui.press(key)
    except Exception as e:
        print(f"Key Error: {e}")

# 接続中のクライアント数とモニター数を管理
connected_clients = 0
cached_monitor_count = get_monitor_count()

@socketio.on('connect')
def handle_connect():
    global connected_clients
    connected_clients += 1
    print(f" [+] Connected: {request.remote_addr} | Clients: {connected_clients}")
    # 全員に現在の人数とモニター数を通知
    socketio.emit('server_status', {
        'clients': connected_clients,
        'monitors': cached_monitor_count
    })

@socketio.on('disconnect')
def handle_disconnect():
    global connected_clients
    connected_clients = max(0, connected_clients - 1)
    print(f" [-] Disconnected | Clients: {connected_clients}")
    # 全員に現在の人数とモニター数を通知
    socketio.emit('server_status', {
        'clients': connected_clients,
        'monitors': cached_monitor_count
    })

# ==========================================
# 汎用リレー: モジュールが送信したコマンドを全クライアントに転送する
# server.pyは中身を一切解釈しない（モジュール固有の処理を書かない）
# ==========================================
@socketio.on('relay')
def handle_relay(data):
    print(f"Relay: {data.get('type', 'unknown')} - {data.get('action', 'N/A')}")
    emit('relay', data, broadcast=True)

@socketio.on('server_exec')
def handle_server_exec(data):
    """モジュールがサーバー上で実行したいOS操作を受け取る汎用ハンドラ"""
    action = data.get('action', '')
    try:
        if action == 'display_switch':
            import subprocess
            mode = data.get('mode', 'extend')
            valid_modes = ['extend', 'external', 'clone', 'internal']
            if mode in valid_modes:
                subprocess.run(['DisplaySwitch.exe', f'/{mode}'], check=True)
                print(f"Server Exec: DisplaySwitch /{mode}")
            else:
                print(f"Server Exec: Unknown display mode '{mode}'")
        elif action == 'key':
            key = data.get('key', '')
            if key:
                if '+' in key:
                    pyautogui.hotkey(*key.split('+'))
                else:
                    pyautogui.press(key)
        else:
            print(f"Server Exec: Unknown action '{action}'")
    except Exception as e:
        print(f"Server Exec Error: {e}")



if __name__ == '__main__':
    # 豪華な起動画面
    import socket
    hostname = socket.gethostname()
    try:
        local_ip = socket.gethostbyname(hostname)
    except:
        local_ip = "127.0.0.1"

    print("\033[96m" + "="*70)
    # 色指定を先に行い、アスキーアート自体はraw stringで警告を回避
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
    # SSL/TLS設定(mkcertで生成したファイルを指定)
    # 修正: 証明書ファイルもresource_pathを通して参照
    socketio.run(app, host='0.0.0.0', port=PORT, log_output=False, 
                 allow_unsafe_werkzeug=True,
                 ssl_context=(resource_path('cert.pem'), resource_path('key.pem')))
