@echo off
cd /d %~dp0
echo Start Building MouseServer...

:: pyinstaller を python -m pyinstaller として実行します
py -3.12 -m PyInstaller --console --onefile --noconfirm ^
 --hidden-import "engineio.async_drivers.threading" ^
 --add-data "templates;templates" ^
 --add-data "static;static" ^
 --add-data "version.json;." ^
 --add-data "cert.pem;." ^
 --add-data "key.pem;." ^
 --name "MouseServer" ^
 --clean ^
 Mouse_Server.py

echo Build Complete! Check the 'dist' folder.
pause
