import logging
from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit
import ctypes
import pyautogui
import pyperclip
from ctypes import wintypes
import os
import time

# ==========================================
# 設定
# ==========================================
PORT = 5000  # ポート番号が衝突する場合はここを変更してください
# ==========================================

# Flask/Werkzeugの内部エラーログを抑制
import werkzeug.serving
def dummy_log_error(self, *args, **kwargs): pass
werkzeug.serving.WSGIRequestHandler.log_error = dummy_log_error

log = logging.getLogger('werkzeug')
log.setLevel(logging.CRITICAL)

app = Flask(__name__)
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

# モジュール一覧を返すAPI
@app.route('/api/modules')
def list_modules():
    modules_dir = os.path.join(app.static_folder, 'modules')
    if not os.path.exists(modules_dir):
        return jsonify([])
    files = [f for f in os.listdir(modules_dir) if f.endswith('.js')]
    return jsonify(files)

@app.route('/')
def index():
    return render_template('index.html')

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
            # pyautogui.scroll は正で上、負で下（Windows標準）
            # dyはタッチ移動量なので、上スワイプ(負)なら下スクロールさせたい場合は符号反転が必要
            # 今回は「タッチした方向にコンテンツが動く（ナチュラル）」か「バーを動かす（逆）」かによる
            # 前回の動作に戻すため、正負の補正を確認しつつpyautoguiを使用
            
            # 感度調整: dy * 2 程度が標準的だったため戻す
            pyautogui.scroll(int(dy * 2)) 
    except Exception as e:
        print(f"Scroll Error: {e}")

@socketio.on('text')
def handle_text(data):
    try:
        text = data.get('text', '')
        if text:
            pyautogui.write(text)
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

@socketio.on('connect')
def handle_connect():
    print(f"Client connected: {request.remote_addr}")

@socketio.on('disconnect')
def handle_disconnect():
    print("Client disconnected.")

@socketio.on('display_switch')
def handle_display_switch(data):
    # 【究極のシンプル化】
    # クライアントから送られたモードをそのまま実行するだけ
    try:
        import subprocess
        target = data.get('mode', 'extend') # 'extend' または 'external'
        
        # DisplaySwitch.exe は引数に /extend, /clone, /internal, /external を取る
        # subprocess.run を使用し、shell=False (デフォルト) で安全に実行
        if target == 'extend':
            subprocess.run(['DisplaySwitch.exe', '/extend'], check=True)
        elif target == 'external':
            subprocess.run(['DisplaySwitch.exe', '/external'], check=True)
        elif target == 'clone':
            subprocess.run(['DisplaySwitch.exe', '/clone'], check=True)
        elif target == 'internal':
            subprocess.run(['DisplaySwitch.exe', '/internal'], check=True)
        else:
            print(f"DisplaySwitch: Unknown mode '{target}'")

        print(f"DisplaySwitch Executed: {target}")
    except FileNotFoundError:
        print("DisplaySwitch.exe not found. This feature is only available on Windows.")
    except subprocess.CalledProcessError as e:
        print(f"DisplaySwitch Command Failed: {e}")
    except Exception as e:
        print(f"DisplaySwitch Error: {e}")

@socketio.on('video_cmd')
def handle_video_cmd(data):
    # すべてのクライアントに転送（これによりPC側のブラウザが受信してJSで実行できる）
    emit('video_execute', data, broadcast=True)
    print(f"Video Command Broadcast: {data.get('action')}")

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
    print(f"\033[93m  【サーバー状態】  \033[92mオンライン (超低遅延モード)")
    print(f"\033[93m  【PCホスト名】    \033[97m{hostname}.local")
    print(f"\033[93m  【ローカルIP】    \033[97m{local_ip}")
    print(f"\033[93m  【ポート番号】    \033[97m{PORT}")
    print("\033[96m" + "-"*70)
    print(f"\033[95m  【接続用URL】     \033[94m\033[4mhttp://{hostname}.local:{PORT}\033[0m")
    print("\033[96m" + "-"*70)
    print("\033[91m  【重要】 システム画面やインストーラーを操作するには、")
    print("         VSCodeやターミナルを「管理者として実行」してください。")
    print("\033[96m" + "="*70 + "\033[0m")
    # デバッグモードは無効（VSCodeなどのデバッガと競合するため）
    socketio.run(app, host='0.0.0.0', port=PORT, log_output=False)
