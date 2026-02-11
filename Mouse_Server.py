import logging
from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit
import ctypes
import pyautogui
import pyperclip

# Flaskのログを抑制（うざったい接続ログを消す）
log = logging.getLogger('werkzeug')
log.setLevel(logging.ERROR)

app = Flask(__name__)
app.config['SECRET_KEY'] = 'secret!'
# Windowsで安定する threading モードに変更
socketio = SocketIO(app, async_mode='threading', cors_allowed_origins='*')

# --- Windows API (Fast Mouse Movement) ---
# ctypes structures for mouse input
PUL = ctypes.POINTER(ctypes.c_ulong)
class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", ctypes.c_ushort),
                ("wScan", ctypes.c_ushort),
                ("dwFlags", ctypes.c_ulong),
                ("time", ctypes.c_ulong),
                ("dwExtraInfo", PUL)]
class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg", ctypes.c_ulong),
                ("wParamL", ctypes.c_ushort),
                ("wParamH", ctypes.c_ushort)]
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", ctypes.c_long),
                ("dy", ctypes.c_long),
                ("mouseData", ctypes.c_ulong),
                ("dwFlags", ctypes.c_ulong),
                ("time", ctypes.c_ulong),
                ("dwExtraInfo", PUL)]
class INPUT_I(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT),
                ("mi", MOUSEINPUT),
                ("hi", HARDWAREINPUT)]
class INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_ulong),
                ("ii", INPUT_I)]

# Constants
INPUT_MOUSE = 0
MOUSEEVENTF_MOVE = 0x0001
# MOUSEEVENTF_ABSOLUTE = 0x8000 # Relative movement is default (0)

# Function to send mouse move event directly via potential Windows API
def fast_move_relative(dx, dy):
    extra = ctypes.c_ulong(0)
    ii_ = INPUT_I()
    ii_.mi = MOUSEINPUT(dx, dy, 0, MOUSEEVENTF_MOVE, 0, ctypes.pointer(extra))
    x = INPUT(INPUT_MOUSE, ii_)
    ctypes.windll.user32.SendInput(1, ctypes.pointer(x), ctypes.sizeof(x))

# --- Flask Routes ---
@app.route('/')
def index():
    return render_template('index.html')

# --- SocketIO Events ---
@socketio.on('connect')
def test_connect():
    print('Client connected:', request.remote_addr)

@socketio.on('move')
def handle_move(data):
    try:
        dx = int(data.get('dx', 0))
        dy = int(data.get('dy', 0))
        if dx != 0 or dy != 0:
            # Use ctypes for ultra-fast relative movement
            fast_move_relative(dx, dy)
    except Exception as e:
        print(f"Move error: {e}")

@socketio.on('click')
def handle_click(data):
    try:
        button = data.get('button', 'left')
        double = data.get('double', False)
        
        # Using pyautogui for clicks as they are less latency-critical than movement
        clicks = 2 if double else 1
        pyautogui.click(button=button, clicks=clicks)
        print(f"Click: {button} {'double' if double else 'single'}")
    except Exception as e:
        print(f"Click error: {e}")

@socketio.on('scroll')
def handle_scroll(data):
    try:
        dy = int(data.get('dy', 0))
        if dy != 0:
            pyautogui.scroll(dy * 2) # Adjust scroll speed multiplier as needed
    except Exception as e:
        print(f"Scroll error: {e}")

@socketio.on('text')
def handle_text(data):
    try:
        text = data.get('text', '')
        if text:
            # Clipboard method for Japanese support
            pyperclip.copy(text)
            # Short sleep might be needed? Usually not with direct key press
            # Using hotkey is safer
            pyautogui.hotkey('ctrl', 'v')
            print(f"Pasted: {text}")
    except Exception as e:
        print(f"Text error: {e}")

@socketio.on('key')
def handle_key(data):
    try:
        key = data.get('key', '')
        if key:
            pyautogui.press(key)
            print(f"Pressed: {key}")
    except Exception as e:
        print(f"Key error: {e}")

if __name__ == '__main__':
    # PyAutoGUI failsafe disable for headless operation if needed, but risky
    # pyautogui.FAILSAFE = False 
    pyautogui.PAUSE = 0 # Minimize pyautogui delay
    
    print("--------------------------------------------------")
    print("Mouse Server Started!")
    print(f"URL: http://pc-200405.local:5000")
    print("--------------------------------------------------")
    
    # log_output=False でさらに内部ログを抑制
    socketio.run(app, host='0.0.0.0', port=5000, log_output=False)
