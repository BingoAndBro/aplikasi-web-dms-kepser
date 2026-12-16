"""Pembuat Word untuk buku panduan: judul, langkah, tabel, kotak catatan, perintah, dan gambar bernomor."""
import io
import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image

AKAR = Path(__file__).resolve().parent.parent
GAMBAR = AKAR / "gambar"
ORANYE, GELAP, ABU, MERAH = "C2410C", "1C1917", "57534E", "D92D20"
LEBAR_ISI = 16.0
KOTAK = {
    "catatan": ("Catatan", "1D4ED8", "EFF6FF"),
    "penting": ("Penting", "B45309", "FFFBEB"),
    "jangan": ("Peringatan", "B91C1C", "FEF2F2"),
    "tips": ("Tips", "15803D", "F0FDF4"),
}


def _warna(hex_):
    return RGBColor.from_string(hex_)


def _el(nama, **attr):
    e = OxmlElement(nama)
    for k, v in attr.items():
        e.set(qn("w:" + k), str(v))
    return e


class Buku:
    def __init__(self, judul, subjudul, untuk):
        self.judul = judul
        self.d = d = Document()
        self.bab = self.sub = self.nomor_gambar = 0
        self.gambar_kurang = []
        s = d.sections[0]
        s.page_width, s.page_height = Cm(21), Cm(29.7)
        s.left_margin = s.right_margin = Cm(2.5)
        s.top_margin, s.bottom_margin = Cm(2.3), Cm(2.1)
        self._gaya()
        self._num_dasar()
        self._sampul(subjudul, untuk)
        self._kaki()

    # ---------- kerangka ----------
    def _gaya(self):
        st = self.d.styles
        n = st["Normal"]
        n.font.name, n.font.size = "Calibri", Pt(11)
        n.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
        n.element.rPr.append(_el("w:lang", val="id-ID"))
        n.paragraph_format.space_after = Pt(6)
        n.paragraph_format.line_spacing = 1.12
        for nama, ukuran, warna, sblm, ssdh in (("Heading 1", 22, ORANYE, 0, 12), ("Heading 2", 15, ORANYE, 18, 6), ("Heading 3", 12.5, GELAP, 13, 4)):
            h = st[nama]
            h.font.name, h.font.size, h.font.bold, h.font.color.rgb = "Calibri", Pt(ukuran), True, _warna(warna)
            for a in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
                h.element.rPr.rFonts.attrib.pop(qn("w:" + a), None)
            h.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
            h.paragraph_format.space_before, h.paragraph_format.space_after = Pt(sblm), Pt(ssdh)
            h.paragraph_format.keep_with_next = True
        st["Heading 1"].paragraph_format.page_break_before = True
        for n_toc, kiri in ((1, 0), (2, 0.5)):
            t = st.add_style(f"toc {n_toc}", WD_STYLE_TYPE.PARAGRAPH, builtin=True)
            t.base_style = n
            t.font.bold = n_toc == 1
            t.paragraph_format.left_indent = Cm(kiri)
            t.paragraph_format.space_before, t.paragraph_format.space_after = Pt(4 if n_toc == 1 else 0), Pt(1)
            t.paragraph_format.line_spacing = 1.0
            t.paragraph_format.tab_stops.add_tab_stop(Cm(LEBAR_ISI), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        c = st["Caption"]
        c.font.name, c.font.size, c.font.italic, c.font.bold, c.font.color.rgb = "Calibri", Pt(9.5), False, False, _warna(ABU)
        c.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
        c.paragraph_format.space_after = Pt(10)

    def _num_dasar(self):
        akar = self.d.part.numbering_part.numbering_definitions._numbering
        self._akar_num = akar
        for id_, fmt, teks in ((90, "decimal", "%1."), (91, "bullet", "•"), (92, "bullet", "☐")):
            a = _el("w:abstractNum", abstractNumId=id_)
            a.append(_el("w:multiLevelType", val="hybridMultilevel"))
            lvl = _el("w:lvl", ilvl=0)
            lvl.append(_el("w:start", val=1))
            lvl.append(_el("w:numFmt", val=fmt))
            lvl.append(_el("w:lvlText", val=teks))
            lvl.append(_el("w:lvlJc", val="left"))
            ppr = _el("w:pPr")
            ppr.append(_el("w:ind", left=454, hanging=340 if id_ != 92 else 400))
            lvl.append(ppr)
            rpr = _el("w:rPr")
            if id_ == 92:
                rpr.append(_el("w:rFonts", ascii="Segoe UI Symbol", hAnsi="Segoe UI Symbol"))
            if id_ == 90:
                rpr.append(_el("w:b"))
                rpr.append(_el("w:color", val=ORANYE))
            lvl.append(rpr)
            a.append(lvl)
            akar.insert(0, a)
        self._num = 900
        self._poin, self._centang = self._num_baru(91), self._num_baru(92)

    def _num_baru(self, abstrak, ulang=False):
        self._num += 1
        n = _el("w:num", numId=self._num)
        n.append(_el("w:abstractNumId", val=abstrak))
        if ulang:
            o = _el("w:lvlOverride", ilvl=0)
            o.append(_el("w:startOverride", val=1))
            n.append(o)
        self._akar_num.append(n)
        return self._num

    def _sampul(self, subjudul, untuk):
        d = self.d
        for _ in range(4):
            d.add_paragraph()
        p = d.add_paragraph()
        r = p.add_run("BPS KABUPATEN KEPULAUAN SERIBU")
        r.bold, r.font.size, r.font.color.rgb = True, Pt(12), _warna(ABU)
        p = d.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(self.judul.replace(" DMS Kepser", "\nDMS Kepser"))
        r.bold, r.font.size, r.font.color.rgb = True, Pt(36), _warna(ORANYE)
        p = d.add_paragraph()
        r = p.add_run(subjudul)
        r.font.size, r.font.color.rgb = Pt(17), _warna(GELAP)
        garis = _el("w:pBdr")
        garis.append(_el("w:bottom", val="single", sz=18, space=14, color=ORANYE))
        p._p.get_or_add_pPr().append(garis)
        p = d.add_paragraph()
        p.paragraph_format.space_before = Pt(18)
        self._isi(p, untuk)
        p = d.add_paragraph()
        self._isi(p, "Desember 2026")
        p = d.add_paragraph()
        p.paragraph_format.page_break_before = True
        r = p.add_run("Daftar Isi")
        r.bold, r.font.size, r.font.color.rgb = True, Pt(22), _warna(ORANYE)
        self._medan(d.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u', "Klik kanan di sini, lalu pilih Update Field.")

    def _medan(self, p, kode, isi=""):
        for tipe in ("begin", None, "separate", "isi", "end"):
            r = p.add_run()
            if tipe == "isi":
                r.text = isi
            elif tipe is None:
                t = _el("w:instrText")
                t.set(qn("xml:space"), "preserve")
                t.text = f" {kode} "
                r._r.append(t)
            else:
                r._r.append(_el("w:fldChar", fldCharType=tipe))

    def _kaki(self):
        s = self.d.sections[0]
        s.different_first_page_header_footer = True
        p = s.footer.paragraphs[0]
        p.style = self.d.styles["Normal"]
        p.paragraph_format.tab_stops.add_tab_stop(Cm(LEBAR_ISI), alignment=2)
        r = p.add_run(f"{self.judul}\t")
        self._medan(p, "PAGE", "1")
        for r in p.runs:
            r.font.size, r.font.color.rgb = Pt(9), _warna(ABU)

    # ---------- teks ----------
    def _isi(self, p, teks, ukuran=None, warna=None):
        """**tebal** dan `perintah` di dalam teks; perintah boleh berada di dalam bagian tebal."""
        for bagian in re.split(r"(\*\*.+?\*\*)", teks):
            tebal = bagian.startswith("**") and len(bagian) > 4
            for b in re.split(r"(`.+?`)", bagian[2:-2] if tebal else bagian):
                if not b:
                    continue
                kode = b.startswith("`") and len(b) > 2
                r = p.add_run(b[1:-1] if kode else b)
                if tebal:
                    r.bold = True
                if kode:
                    r.font.name, r.font.size = "Consolas", Pt((ukuran or 11) - 1)
                    r._r.get_or_add_rPr().append(_el("w:noProof"))
                elif ukuran:
                    r.font.size = Pt(ukuran)
                if warna:
                    r.font.color.rgb = _warna(warna)
        return p

    def h1(self, teks):
        self.bab += 1
        self.sub = 0
        self.d.add_heading(f"{self.bab}. {teks}", 1)

    def lampiran(self, huruf, teks):
        self.bab, self.sub = huruf, 0
        self.d.add_heading(f"Lampiran {huruf}. {teks}", 1)

    def h2(self, teks):
        self.sub += 1
        self.d.add_heading(f"{self.bab}.{self.sub} {teks}", 2)

    def h3(self, teks):
        self.d.add_heading(teks, 3)

    def p(self, teks, rapat=False):
        p = self._isi(self.d.add_paragraph(), teks)
        if rapat:
            p.paragraph_format.keep_with_next = True
        return p

    def _daftar(self, butir, num):
        for b in butir:
            p = self._isi(self.d.add_paragraph(), b)
            p.paragraph_format.space_after = Pt(3)
            ppr = p._p.get_or_add_pPr()
            np = _el("w:numPr")
            np.append(_el("w:ilvl", val=0))
            np.append(_el("w:numId", val=num))
            ppr.insert(0, np)
        p.paragraph_format.space_after = Pt(8)

    def langkah(self, *butir):
        self._daftar(butir, self._num_baru(90, ulang=True))

    def poin(self, *butir):
        self._daftar(butir, self._poin)

    def centang(self, *butir):
        self._daftar(butir, self._centang)

    # ---------- tabel dan kotak ----------
    def _arsir(self, sel, hex_):
        sel._tc.get_or_add_tcPr().append(_el("w:shd", val="clear", color="auto", fill=hex_))

    def _garis(self, t, **sisi):
        b = _el("w:tblBorders")
        for nama in ("top", "left", "bottom", "right", "insideH", "insideV"):
            ukuran, warna = sisi.get(nama, (0, None))
            b.append(_el("w:" + nama, val="single" if ukuran else "nil", sz=ukuran, space=0, color=warna or "auto"))
        t._tbl.tblPr.append(b)

    def _tabel_dasar(self, baris, lebar):
        t = self.d.add_table(rows=baris, cols=len(lebar))
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.autofit = False
        m = _el("w:tblCellMar")
        for s, v in (("top", 60), ("left", 110), ("bottom", 60), ("right", 110)):
            m.append(_el("w:" + s, w=v, type="dxa"))
        t._tbl.tblPr.append(m)
        for i, w in enumerate(lebar):
            t.columns[i].width = Cm(w)
            for r in t.rows:
                r.cells[i].width = Cm(w)
        return t

    def _spasi(self, pt=4):
        p = self.d.add_paragraph()
        p.paragraph_format.space_after = Pt(pt)  # jarak di ujung halaman diabaikan Word, jadi tidak membuat halaman kosong
        p.paragraph_format.line_spacing = Pt(1)

    def tabel(self, kepala, isi, lebar):
        k = LEBAR_ISI / sum(lebar)
        t = self._tabel_dasar(1 + len(isi), [w * k for w in lebar])
        g = (4, "D6D3D1")
        self._garis(t, top=g, left=g, bottom=g, right=g, insideH=g, insideV=g)
        for j, teks in enumerate(kepala):
            c = t.rows[0].cells[j]
            self._arsir(c, ORANYE)
            self._isi(c.paragraphs[0], f"**{teks}**", 10, "FFFFFF")
        t.rows[0]._tr.get_or_add_trPr().append(_el("w:tblHeader"))
        for i, baris in enumerate(isi, 1):
            t.rows[i]._tr.get_or_add_trPr().append(_el("w:cantSplit"))
            for j, teks in enumerate(baris):
                c = t.rows[i].cells[j]
                if i % 2 == 0:
                    self._arsir(c, "FAFAF9")
                for n, bagian in enumerate(teks.split("\n")):
                    self._isi(c.paragraphs[0] if n == 0 else c.add_paragraph(), bagian, 10)
        for r in t.rows:
            for c in r.cells:
                for p in c.paragraphs:
                    p.paragraph_format.space_after = Pt(1)
                    # tabel pendek tidak terpotong; tabel panjang cukup kepalanya yang menempel ke baris pertama
                    p.paragraph_format.keep_with_next = (len(isi) <= 8 and r is not t.rows[-1] and r._tr is not t.rows[-1]._tr) or r._tr is t.rows[0]._tr
        self._spasi(10)

    def kotak(self, jenis, *teks):
        label, warna, latar = KOTAK[jenis]
        t = self._tabel_dasar(1, [LEBAR_ISI])
        self._garis(t, left=(36, warna))
        t.rows[0]._tr.get_or_add_trPr().append(_el("w:cantSplit"))
        c = t.rows[0].cells[0]
        self._arsir(c, latar)
        for i, b in enumerate(teks):
            p = c.paragraphs[0] if i == 0 else c.add_paragraph()
            p.paragraph_format.space_after = Pt(2)
            if i == 0:
                r = p.add_run(label + ". ")
                r.bold, r.font.size, r.font.color.rgb = True, Pt(10.5), _warna(warna)
            self._isi(p, b, 10.5)
        self._spasi(10)

    def kode(self, teks):
        t = self._tabel_dasar(1, [LEBAR_ISI])
        g = (4, "D6D3D1")
        self._garis(t, top=g, left=g, bottom=g, right=g)
        c = t.rows[0].cells[0]
        self._arsir(c, "F5F5F4")
        baris = teks.strip("\n").split("\n")
        if len(baris) <= 22:
            t.rows[0]._tr.get_or_add_trPr().append(_el("w:cantSplit"))
        for i, b in enumerate(baris):
            p = c.paragraphs[0] if i == 0 else c.add_paragraph()
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.0
            r = p.add_run(b)
            r.font.name, r.font.size = "Consolas", Pt(8.5)
            r._r.get_or_add_rPr().append(_el("w:noProof"))
        self._spasi(10)

    # ---------- gambar ----------
    def gambar(self, nama, judul, nomor=None, lebar=None):
        """nomor: penjelasan untuk angka merah di gambar, berurutan mulai dari 1."""
        self.nomor_gambar += 1
        file = GAMBAR / f"{nama}.png"
        p = self.d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(4), Pt(3)
        if file.exists():
            im = Image.open(file).convert("RGB")
            css = im.width / 2
            cm = lebar or (LEBAR_ISI if css > 800 else max(8.0, min(11.0, css * 16 / 900)))
            if cm * im.height / im.width > 15.5:
                cm = 15.5 * im.width / im.height
            maks = int(cm / 2.54 * 260)
            if im.width > maks:
                im = im.resize((maks, round(im.height * maks / im.width)), Image.LANCZOS)
            f = io.BytesIO()
            im.save(f, "JPEG", quality=92, subsampling=0, optimize=True)
            f.seek(0)
            gbr = p.add_run().add_picture(f, width=Cm(cm))
            gbr._inline.docPr.set("descr", judul)
        else:
            self.gambar_kurang.append((self.nomor_gambar, nama, judul))
            r = p.add_run(f"[ TEMPEL GAMBAR DI SINI ]\n{nama.split('/')[-1]}.png")
            r.bold, r.font.size, r.font.color.rgb = True, Pt(12), _warna(MERAH)
            ppr = p._p.get_or_add_pPr()
            b = _el("w:pBdr")
            for s in ("top", "left", "bottom", "right"):
                b.append(_el("w:" + s, val="dashed", sz=12, space=24, color=MERAH))
            ppr.append(b)
            p.paragraph_format.left_indent = p.paragraph_format.right_indent = Cm(2)
            p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(30), Pt(30)
        c = self.d.add_paragraph(style="Caption")
        r = c.add_run("Gambar ")
        r.bold = True
        self._medan(c, "SEQ Gambar \\* ARABIC", str(self.nomor_gambar))
        c.add_run(f". {judul}")
        if nomor:
            c.paragraph_format.keep_with_next = True
            c.paragraph_format.space_after = Pt(4)
            t = self._tabel_dasar(len(nomor), [1.0, LEBAR_ISI - 1.0])
            self._garis(t, insideH=(4, "E7E5E4"))
            for i, teks in enumerate(nomor):
                t.rows[i]._tr.get_or_add_trPr().append(_el("w:cantSplit"))
                a, b = t.rows[i].cells
                a.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
                self._isi(a.paragraphs[0], f"**{i + 1}**", 11, MERAH)
                self._isi(b.paragraphs[0], teks, 10.5)
                for c_ in (a, b):
                    c_.paragraphs[0].paragraph_format.space_after = Pt(0)
                    c_.paragraphs[0].paragraph_format.keep_with_next = i < len(nomor) - 1
            self._spasi(10)

    def simpan(self, nama):
        self.d.core_properties.title = self.judul
        self.d.core_properties.author = "BPS Kabupaten Kepulauan Seribu"
        self.d.save(AKAR / nama)
        print(nama, "| gambar:", self.nomor_gambar, "| belum ada:", len(self.gambar_kurang))
        for n, f, j in self.gambar_kurang:
            print(f"   Gambar {n}: {f}.png - {j}")

