@echo off
cd /d %~dp0
echo Start Building MouseServer...

:: version.json からバージョン番号を取得して変数にセット
for /f "delims=" %%i in ('py -3.12 -c "import json; print(json.load(open('version.json'))['version'])"') do set APP_VERSION=%%i
echo Detected Version: %APP_VERSION%

:: pyinstaller を python -m pyinstaller として実行します
py -3.12 -m PyInstaller --noconsole --onefile --noconfirm ^
 --hidden-import "engineio.async_drivers.threading" ^
 --hidden-import "PySide6.QtCore" ^
 --hidden-import "PySide6.QtGui" ^
 --hidden-import "PySide6.QtWidgets" ^
 --add-data "templates;templates" ^
 --add-data "static;static" ^
 --add-data "version.json;." ^
 --add-data "cert.pem;." ^
 --add-data "key.pem;." ^
 --name "MouseServer_v%APP_VERSION%" ^
 --clean ^
 Mouse_Server.py

echo Build Complete! Check the 'dist' folder.
pause
