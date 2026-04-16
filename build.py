import PyInstaller.__main__
import os
import json
import sys

# アプリの設定
APP_NAME = "MouseServer"
MAIN_SCRIPT = "Mouse_Server.py"

def generate_version_info():
    """version.jsonを読み込んでbuild/version_info.txtを動的に生成する"""
    try:
        # buildフォルダの存在確認
        if not os.path.exists("build"):
            os.makedirs("build")

        with open("version.json", "r", encoding="utf-8") as f:
            v_data = json.load(f)
            ver_str = v_data.get("version", "0.0.0")
            company = v_data.get("company", "")
            copyright = v_data.get("copyright", "")
            description = v_data.get("description", "Mouse Server")
            
        # "0.11.15" -> (0, 11, 15, 0) 形式に変換
        v_parts = [int(p) for p in ver_str.split(".")]
        while len(v_parts) < 4:
            v_parts.append(0)
        v_tuple = tuple(v_parts)

        info_content = f"""
VSVersionInfo(
  ffi=FixedFileInfo(
    filevers={v_tuple},
    prodvers={v_tuple},
    mask=0x3f,
    flags=0x0,
    OS=0x40004,
    fileType=0x1,
    subtype=0x0,
    date=(0, 0)
    ),
  kids=[
    StringFileInfo(
      [
      StringTable(
        u'041104b0',
        [StringStruct(u'CompanyName', u'{company}'),
        StringStruct(u'FileDescription', u'{description}'),
        StringStruct(u'FileVersion', u'{ver_str}'),
        StringStruct(u'InternalName', u'{APP_NAME}'),
        StringStruct(u'LegalCopyright', u'{copyright}'),
        StringStruct(u'OriginalFilename', u'{APP_NAME}.exe'),
        StringStruct(u'ProductName', u'{description}'),
        StringStruct(u'ProductVersion', u'{ver_str}')])
      ]), 
    VarFileInfo([VarStruct(u'Translation', [1041, 1200])])
  ]
)
"""
        version_file_path = os.path.join("build", "version_info.txt")
        with open(version_file_path, "w", encoding="utf-8") as f:
            f.write(info_content.strip())
        print(f"--- {version_file_path} を更新しました (v{ver_str}) ---")
        return True, ver_str
    except Exception as e:
        print(f"Error generating version info: {e}")
        return False, "0.0.0"

def build():
    # バージョン情報の同期
    success, ver_str = generate_version_info()
    if not success:
        print("警告: バージョン情報の生成に失敗しました。")

    full_app_name = f"{APP_NAME}_v{ver_str}"
    print(f"--- {full_app_name} のビルドを開始します ---")

    # PyInstallerのオプション設定 (build_exe.bat の内容を移植)
    dist_path = os.path.join("dist", "Mouse_Server")
    version_file = os.path.join("build", "version_info.txt")

    opts = [
        MAIN_SCRIPT,
        f"--name={full_app_name}",
        f"--distpath={dist_path}",
        "--onefile",
        "--noconsole",
        "--noconfirm",
        "--clean",
        "--hidden-import=engineio.async_drivers.threading",
        "--hidden-import=PySide6.QtCore",
        "--hidden-import=PySide6.QtGui",
        "--hidden-import=PySide6.QtWidgets",
        "--add-data=templates;templates",
        "--add-data=static;static",
        "--add-data=version.json;.",
        "--add-data=cert.pem;.",
        "--add-data=key.pem;.",
        f"--version-file={version_file}",
    ]

    # ビルド実行
    PyInstaller.__main__.run(opts)

    print(f"\n--- ビルド完了 ---")
    print(f"{dist_path}/{full_app_name}.exe が生成されました。")

if __name__ == "__main__":
    build()
