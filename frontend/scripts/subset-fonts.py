"""按首页用字和 Unicode 顺序生成可变字体，不参与日常 Vite 构建。

使用 Python 3、HarfBuzz 15.1.0 (含 subset) 和 Node 24.14.0。
py subset-fonts.py <NotoSansSC-VF.ttf> <HarfBuzz 动态库目录> <新输出目录>
把输出的 assets/fonts 放到 public/assets/fonts，fonts.css 放到 src/app，
按输出更新 index.html 的两条 preload。保留 public/fonts 下的两份 OFL。
"""
import ctypes as c
import hashlib
import itertools
import os
from pathlib import Path
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HOME = (
    "单席位。你看板输入账号密码中缺汇未金查看细轻量易黑胶应器季超字体由小米和供与学习处临项随身听室歌双目组协资料库"
    "正在读取我的订阅支出分析续费记录添加登录管理员卡片日历清单当前已过期会员待开始年个月天后今明到昨日自动核对付款确认本笔全部次"
    "云服网络设计创作工具影音娱乐教育游戏购物电商办公效率存储生活其他服务剩余时长提前提醒主号家庭套餐标准高级版免费百度网盘移动电脑"
    "天翼京东盒马淘宝哔哩苹果音乐腾讯视频星图节点机场闪盾香港新加坡日本美国台湾韩国线路总额合计费用均价格为零暂无数据实际支付人民币"
    "更多设置别名私人备注分类保存取消更改详情开通周期时间自定义金额币种选择返回历史"
    "请使用按天周每笔仅本次未开始待确认还剩下次过期截止将至开启关闭状态最新近日跨月新建自动管理恢复查看列表筛选"
    "一二三四五六七八九十元个数笔支出趋势对比无有效应付预计明细隐藏显示本月结算手动刷新所有服务月度年度共享团队版"
    "个人专业永久连续包月普通会员家庭组独享无限流量空间备份高级节点全球订阅计划服务器加速器手机邮箱"
    "没有符合条件的订阅清除筛选搜索排序名称从高到低切换平铺叠卡手机端本期结束时间汇率待补点击重试置顶"
    "加载失败刷新同步错误大会员超级会员轻量应用服务器游戏通行证港澳台海外新加坡节点北美欧洲地区亚太线路"
    "，。！？、：「」（）￥／≈→"
)
# 此版本 Inter Latin 的实际 cmap。仅从 Noto 中排除已经交给 Inter 的字符。
INTER = (
    "U+0000,U+0020-007E,U+00A0-00AC,U+00AE-00FF,U+0131,U+0152-0153,U+02BB-02BC,"
    "U+02C6,U+02DA,U+02DC,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+2002,U+2009,"
    "U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,"
    "U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212,U+FEFF"
)
CHUNK = 144
P, U = c.c_void_p, c.c_uint


def bind(lib, name, result, *args):
    func = getattr(lib, "hb_" + name)
    func.restype, func.argtypes = result, args
    return func


def face_from(data):
    blob = bind(hb, "blob_create", P, P, U, U, P, P)(data, len(data), 0, None, None)
    face = bind(hb, "face_create", P, P, U)(blob, 0)
    bind(hb, "blob_destroy", None, P)(blob)
    return face


def cmap(face):
    codes = bind(hb, "set_create", P)()
    bind(hb, "face_collect_unicodes", None, P, P)(face, codes)
    advance = bind(hb, "set_next", U, P, P)
    current = U(-1)
    result = set()
    while advance(codes, c.byref(current)):
        result.add(current.value)
    bind(hb, "set_destroy", None, P)(codes)
    return result


def subset(face, codes):
    request = bind(sub, "subset_input_create_or_fail", P)()
    chars = bind(sub, "subset_input_unicode_set", P, P)(request)
    add = bind(hb, "set_add", None, P, U)
    # HB_SUBSET_SETS_NAME_ID 默认仅保留 0–6，另保留许可、许可 URL 和排印家族名。
    names = bind(sub, "subset_input_set", P, P, U)(request, 4)
    for name_id in (13, 14, 16, 17):
        add(names, name_id)
    for code in codes:
        add(chars, code)
    part = bind(sub, "subset_or_fail", P, P, P)(face, request)
    bind(sub, "subset_input_destroy", None, P)(request)
    if not part or cmap(part) != set(codes):
        raise ValueError("分片 cmap 与请求不符")
    blob = bind(hb, "face_reference_blob", P, P)(part)
    size = U()
    data = bind(hb, "blob_get_data", P, P, P)(blob, c.byref(size))
    result = c.string_at(data, size.value)
    bind(hb, "blob_destroy", None, P)(blob)
    bind(hb, "face_destroy", None, P)(part)
    return result


def base128(n):
    digits = bytearray([n & 127])
    while n >= 128:
        n >>= 7
        digits.append(128 | (n & 127))
    return bytes(reversed(digits))


def woff2(sfnt):
    # WOFF2 原表不变换。glyf/loca 的 null transform 编号是 3，其他表是 0。
    count = struct.unpack_from(">H", sfnt, 4)[0]
    directory, payload = bytearray(), bytearray()
    for i in range(count):
        tag, _, offset, length = struct.unpack_from(">4sIII", sfnt, 12 + i * 16)
        directory.append(0xff if tag in (b"glyf", b"loca") else 0x3f)
        directory.extend(tag + base128(length))
        payload.extend(sfnt[offset:offset + length])
    js = "process.stdout.write(require('node:zlib').brotliCompressSync(require('node:fs').readFileSync(0)))"
    compressed = subprocess.run(["node", "-e", js], input=payload, stdout=subprocess.PIPE, check=True).stdout
    body = directory + compressed
    body.extend(bytes(-len(body) % 4))
    return struct.pack(">4s4sIHHIIHHIIIII", b"wOF2", sfnt[:4], 48 + len(body), count,
                       0, len(sfnt), len(compressed), 1, 0, 0, 0, 0, 0, 0) + body


def ranges(codes):
    for _, group in itertools.groupby(enumerate(codes), lambda pair: pair[1] - pair[0]):
        values = [n for _, n in group]
        yield f"U+{values[0]:04X}" + (f"-{values[-1]:04X}" if len(values) > 1 else "")


def build(source, out):
    inter, = (Path(__file__).resolve().parents[1] / "public/assets/fonts").glob("inter-latin-*.woff2")
    latin = inter.read_bytes()
    if hashlib.sha256(latin).hexdigest() != "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62":
        raise ValueError("Inter 版本改变，请重新核对 INTER 码点")
    if hashlib.sha256(source).hexdigest() != "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da":
        raise ValueError("请核实 Noto Sans SC 源文件及授权")
    output = out / "assets/fonts"
    output.mkdir(parents=True, exist_ok=False)
    css = []

    def emit(name, family, data, coverage):
        filename = f"{name}-{hashlib.sha256(data).hexdigest()[:12]}.woff2"
        (output / filename).write_bytes(data)
        css.append(f'@font-face{{font-family:{family};font-weight:400 600;font-display:swap;'
                   f'src:url("/assets/fonts/{filename}") format("woff2");unicode-range:{coverage}}}')
        if len(css) <= 2:
            print(f"preload /assets/fonts/{filename} ({len(data)} B)", flush=True)

    emit("inter-latin", "Inter", latin, INTER)
    face = face_from(source)
    codes = cmap(face)
    for interval in INTER.split(","):
        ends = [int(n, 16) for n in interval[2:].split("-")]
        codes.difference_update(range(ends[0], ends[-1] + 1))
    home = sorted(set(map(ord, HOME)))
    # 将其他界面文案集中到一片，打开编辑表单时避免同时请求大量分散的汉字。
    src = Path(__file__).resolve().parents[1] / "src"
    text = "".join(p.read_text("utf8") for p in src.rglob("*.ts*") if p.is_file())
    ui = sorted(codes.intersection(map(ord, text)).difference(home))
    rest = sorted(codes.difference(home, ui))
    parts = [home, ui] + [rest[i:i + CHUNK] for i in range(0, len(rest), CHUNK)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i, data in enumerate(pool.map(woff2, (subset(face, part) for part in parts))):
            name = ("home", "ui")[i] if i < 2 else f"{i - 1:03}"
            emit("noto-sc-" + name, '"Noto Sans SC"', data, ",".join(ranges(parts[i])))
    bind(hb, "face_destroy", None, P)(face)
    (out / "fonts.css").write_bytes(("\n".join(css) + "\n").encode())
    print(f"Noto Sans SC: {len(home)} + {len(ui)} + {len(rest)} in {len(parts)} files")


if __name__ == "__main__":
    source, libs, out = map(Path, sys.argv[1:])
    if os.name == "nt":
        dll_dir = os.add_dll_directory(str(libs.resolve()))
        hb, sub = (c.CDLL(str(libs / (name + ".dll"))) for name in ("harfbuzz", "harfbuzz-subset"))
    else:
        hb, sub = (c.CDLL(str(libs / ("lib" + name + ".so"))) for name in ("harfbuzz", "harfbuzz-subset"))
    build(source.read_bytes(), out)
