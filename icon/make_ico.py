
from PIL import Image
from pathlib import Path


def convert():
    # 元画像：このスクリプトと同じフォルダ
    icon_dir = Path(__file__).resolve().parent
    src_path = icon_dir / "icon.png"

    # 保存先
    png_path = icon_dir / "app_icon.png"
    ico_path = icon_dir / "app_icon.ico"

    if not src_path.exists():
        print(f"Error: Source image not found at {src_path}")
        return

    # PNGとして保存
    img = Image.open(src_path)
    img.save(png_path)
    print(f"Saved: {png_path}")

    # ICOとして保存（マルチサイズ対応）
    icon_sizes = [
        (16, 16),
        (32, 32),
        (48, 48),
        (64, 64),
        (128, 128),
        (256, 256),
    ]
    img.save(ico_path, sizes=icon_sizes)
    print(f"Converted to ICO: {ico_path}")


if __name__ == "__main__":
    convert()
