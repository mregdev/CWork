from __future__ import annotations

import io, subprocess, sys
from pathlib import Path
import pdfplumber
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT=Path(__file__).resolve().parents[1]; SUBJECTS=ROOT/'public'/'subjects'; TMP=ROOT/'tmp'/'pdfs'/'vector-subjects'; W,H=A4
for n,p in [('Georgia53','georgia.ttf'),('Georgia53-Bold','georgiab.ttf'),('Consolas53','consola.ttf'),('Consolas53-Bold','consolab.ttf')]: pdfmetrics.registerFont(TTFont(n,rf'C:\Windows\Fonts\{p}'))
INK=HexColor('#111111'); MUTED=HexColor('#4C5359'); GRID=HexColor('#DCE2E5'); BOX=HexColor('#F0F2F3')

CONFIG={
'c00':("C'nin ilk adımları",'Karakter çıktısı, döngüler ve sayı yazdırma',60,'6/8','ex05 zorunlu','Bonus yok; en yüksek not 100.'),
'c01':("Pointer'lar, değerler ve diziler",'Pointer mantığı, string uzunluğu ve dizi düzenleme',75,'7/9','ex06 zorunlu','ex07 ve ex08 bonus: 112 ve 125 puana kadar.'),
'c02':('String işleme temelleri','Kopyalama, karakter sınıfları ve güvenli string işlemleri',60,'9/12','İlk 9 egzersiz','ex10 ve ex11 bonus: 112 ve 125 puana kadar.'),
'c03':('String karşılaştırma ve birleştirme','Karşılaştırma, birleştirme ve alt string arama',60,'4/6','İlk 4 egzersiz','Bonus yok; en yüksek not 100.'),
'c04':('String ve sayı işlemleri','Temel çıktı fonksiyonları ve kritik ft_atoi dönüşümü',70,'4/4','ex03 ft_atoi zorunlu','Tüm egzersizler beklenir; en yüksek not 100.'),
'c05':('İterasyon, özyineleme ve sayılar','Özyineleme, kuvvet, Fibonacci ve asal sayılar',75,'6/8','İlk 6 egzersiz','ex07 bonus: 125 puana kadar.'),
'c06':('Program argümanları','argc/argv kullanımı ve komut satırı verisi',60,'2/3','İlk 2 egzersiz','Bonus yok; en yüksek not 100.'),
'c07':('Dinamik bellek ve stringler','malloc, kopyalama, aralık ve string birleştirme',70,'3/4','ex02 zorunlu','Bonus yok; en yüksek not 100.'),
'c08':('Header dosyaları, makrolar ve yapılar','Header tasarımı, makrolar, struct ve dönüşüm',60,'5/6','ex04 zorunlu','Bonus yok; en yüksek not 100.'),
'c09':('Kütüphane üretimi, Makefile ve ft_split','Statik kütüphane, Makefile disiplini ve ayırma algoritması',75,'3/3','ex02 ft_split zorunlu','Tüm egzersizler beklenir; en yüksek not 100.'),
'shell00':('Terminale yeniden giriş','Dosya sistemi, izinler, bağlantılar ve temel Git okuma',55,'4/6','İlk 4 egzersiz','Bonus yok; en yüksek not 100.'),
'shell01':('Küçük komutlardan işlem hatları kur','find, wc, awk ve shell aritmetiği',55,'4/6','İlk 4 egzersiz','Bonus yok; en yüksek not 100.')}
FILES={
'c00':['ft_putchar.c','ft_print_alphabet.c','ft_print_reverse_alphabet.c','ft_print_numbers.c','ft_is_negative.c','ft_print_comb.c','ft_print_comb2.c','ft_putnbr.c'],
'c01':['ft_ft.c','ft_ultimate_ft.c','ft_swap.c','ft_div_mod.c','ft_ultimate_div_mod.c','ft_putstr.c','ft_strlen.c','ft_rev_int_tab.c','ft_sort_int_tab.c'],
'c02':['ft_strcpy.c','ft_strncpy.c','ft_str_is_alpha.c','ft_str_is_numeric.c','ft_str_is_lowercase.c','ft_str_is_uppercase.c','ft_str_is_printable.c','ft_strupcase.c','ft_strlowcase.c','ft_strcapitalize.c','ft_strlcpy.c','ft_putstr_non_printable.c'],
'c03':['ft_strcmp.c','ft_strncmp.c','ft_strcat.c','ft_strncat.c','ft_strstr.c','ft_strlcat.c'],
'c04':['ft_strlen.c','ft_putstr.c','ft_putnbr.c','ft_atoi.c'],
'c05':['ft_iterative_factorial.c','ft_recursive_factorial.c','ft_iterative_power.c','ft_recursive_power.c','ft_fibonacci.c','ft_sqrt.c','ft_is_prime.c','ft_find_next_prime.c'],
'c06':['ft_print_program_name.c','ft_print_params.c','ft_rev_params.c'],
'c07':['ft_strdup.c','ft_range.c','ft_ultimate_range.c','ft_strjoin.c'],
'c08':['ft.h','ft_boolean.h','ft_abs.h','ft_point.h','ft_strs_to_tab.c','ft_show_tab.c'],
'c09':['libft_creator.sh, ft_putchar.c, ft_swap.c, ft_putstr.c, ft_strlen.c, ft_strcmp.c','Makefile','ft_split.c'],
'shell00':['z','permissions.sh','links.sh','list.sh','git_commit.sh','find_backups.sh'],
'shell01':['find_sh.sh','count_files.sh','skip.sh','users.sh','range.sh','add.sh']}

# Verified, short quotations. These are only decorative end-of-page easter eggs.
EASTER={
 'c00':("I'm sorry, Dave. I'm afraid I can't do that.",'HAL 9000 - 2001: A Space Odyssey'),
 'c01':('Talk is cheap. Show me the code.','Linus Torvalds - LKML, 25 Aug 2000'),
 'c09':('Talk is cheap. Show me the code.','Linus Torvalds - LKML, 25 Aug 2000'),
 'shell00':("Roads? Where we're going, we don't need roads.",'Doc Brown - Back to the Future'),
 'shell01':("I'm sorry, Dave. I'm afraid I can't do that.",'HAL 9000 - 2001: A Space Odyssey')}

def original(code): return subprocess.check_output(['git','show',f'HEAD:public/subjects/{code}.pdf'],cwd=ROOT)

def backdrop(c,code,num):
 c.setFillColor(white); c.rect(0,0,W,H,fill=1,stroke=0); c.setStrokeColor(GRID); c.setLineWidth(.45)
 for x in (46,190,334,478): c.line(x,0,x,H)
 for y in (92,276,460,644): c.line(0,y,W,y)
 for a,b,d,e in ((0,470,330,H),(0,0,595,595),(45,90,478,523),(190,0,595,405),(334,0,595,261)): c.line(a,b,d,e)
 c.setStrokeColor(INK); c.setLineWidth(.65); c.rect(28,22,W-56,H-44,fill=0,stroke=1)
 c.setFillColor(INK); c.setFont('Georgia53',8); c.drawString(70,H-47,f'53 / {code.upper()}'); c.drawRightString(W-70,38,str(num))

def wrap(c,text,x,y,width,font='Georgia53',size=10.2,leading=15):
 words=text.split(); lines=[]; line=''
 for word in words:
  test=(line+' '+word).strip()
  if pdfmetrics.stringWidth(test,font,size)<=width: line=test
  else:
   if line: lines.append(line)
   line=word
 if line: lines.append(line)
 c.setFont(font,size)
 for row in lines: c.drawString(x,y,row); y-=leading
 return y

def bullet(c,text,y):
 c.setFillColor(INK); c.setFont('Georgia53',10.2); c.drawString(76,y,'•'); return wrap(c,text,86,y,433,size=10.2,leading=15)-8

def intro(c,code):
 title,summary,passing,minimum,required,bonus=CONFIG[code]
 backdrop(c,code,1); c.setFillColor(INK); c.setFont('Georgia53',27); c.drawCentredString(W/2,738,code.upper())
 c.setFont('Georgia53-Bold',19); c.drawString(76,682,title); c.setFont('Georgia53',10.4); c.drawString(76,654,'Özet: '+summary+'.'); c.drawString(76,630,'Sürüm: 2.0')
 c.setFont('Georgia53-Bold',19); c.drawString(76,574,'I. Genel talimatlar'); y=547
 for t in ('Çalışmanı subjectte belirtilen dilde ve kendi hesabınla hazırla.','Dosya, fonksiyon ve dizin adlarını burada yazıldığı biçimde kullan.','Teslim dosyalarına main fonksiyonu ekleme; global değişken kullanma.','Yalnızca egzersizde açıkça izin verilen harici fonksiyonları kullan.','Kod C projelerinde cc -std=c17 -Wall -Wextra -Werror ile hatasız derlenebilmelidir.','Tanımsız davranış, segmentation fault veya bellek sınırı ihlali teslimi geçersiz yapar.','Egzersizleri ex00 dan başlayarak sıralı gönder; arada boş dizin bırakma.','Teslim Git ile public GitHub deposundan yapılır; depo adı proje koduyla aynı olmalıdır.'): y=bullet(c,t,y)
 c.setFont('Georgia53-Bold',19); c.drawString(76,y-5,'II. Teslim ve değerlendirme'); y-=38; c.setFillColor(BOX); c.rect(70,y-48,455,48,fill=1,stroke=0); c.setFillColor(INK); c.setFont('Consolas53',8.7); c.drawString(82,y-18,f'https://github.com/kullanici/{code}'); c.drawString(82,y-36,'Repo kökü: ex00/, ex01/, ex02/ ...'); c.showPage()
 backdrop(c,code,2); c.setFont('Georgia53-Bold',19); c.drawString(76,742,'II. Teslim ve değerlendirme'); y=708
 for t in ('Projeye kayıt olduğunda 3 günlük proje süresi başlar.','Proje detay ekranına public GitHub depo bağlantını gönder. Sistem son commit\'i sabitler ve sunucuda test eder.',f'Repo kökünde yalnızca exXX dizinleri bulunmalıdır. İstersen hepsini tek bir {code} klasörünün içine koyabilirsin.','README, LICENSE, .gitignore ve .github kabul edilir; beklenmeyen dosyalar ve symlink kabul edilmez.','Dosya başına 64 KB, teslim toplamında 1 MB; depo için 32 MB ve 1500 dosya sınırı uygulanır.','Otomatik test başarılıysa proje öğrenci değerlendirmesine açılır. Kodunu ve kararlarını açıklaman beklenir.','Başarısızlık veya projeyi bırakma sonrasında yeniden kayıt için 15 dakika beklenir.'): y=bullet(c,t,y)
 c.setFont('Georgia53-Bold',19); c.drawString(76,y-2,'III. Notlandırma'); y-=38; c.setFillColor(BOX); c.rect(70,y-76,455,76,fill=1,stroke=0); c.setFillColor(INK); c.setFont('Consolas53',9); c.drawString(82,y-20,f'Geçme notu        {passing}/100'); c.drawString(82,y-40,f'Minimum           {minimum} - {required}'); c.drawString(82,y-60,bonus); c.setFont('Georgia53-Bold',19); c.drawString(76,y-122,'IV. Egzersizler')
 if code in EASTER:
  quote,source=EASTER[code]; c.setFillColor(MUTED); c.setFont('Georgia53',9.2); c.drawRightString(W-76,86,'“'+quote+'”'); c.setFont('Georgia53',7.4); c.drawRightString(W-76,72,source)
 c.showPage()

def lines(page):
 words=page.extract_words(extra_attrs=['fontname','size']); groups=[]
 for w in sorted(words,key=lambda q:(round(float(q['top']),1),float(q['x0']))):
  top=float(w['top'])
  if not groups or abs(groups[-1][0]-top)>1.5: groups.append([top,[]])
  groups[-1][1].append(w)
 out=[]
 for top,ws in groups:
  ws.sort(key=lambda q:float(q['x0'])); rep=dict(ws[0]); rep['mono_ratio']=sum('Consolas' in q.get('fontname','') for q in ws)/len(ws); out.append((top,' '.join(q['text'] for q in ws),rep))
 return out

def font(w):
 n=w.get('fontname','')
 if 'Consolas' in n and w.get('mono_ratio',1)>=.7: return 'Consolas53-Bold' if 'Bold' in n else 'Consolas53'
 return 'Georgia53-Bold' if 'Bold' in n else 'Georgia53'

def exercise(c,code,page,page_no):
 backdrop(c,code,page_no); ls=lines(page); shell=code.startswith('shell'); idx=page_no-3
 if idx>=len(FILES[code]):
  for top,text,w in ls:
   low=text.lower()
   if top<65 or top>780 or 'kişisel havuz arşivi' in low or '42-piscine' in low: continue
   c.setFillColor(INK); c.setFont(font(w),float(w['size'])); c.drawString(float(w['x0']),H-top-float(w['size']),text)
  c.setFillColor(MUTED); c.setFont('Georgia53',9.5); c.drawString(76,190,'• Güncel teslim kaynağı bu subject ve proje detay ekranındaki kurallardır.'); c.drawString(76,171,'• Hazır çözüm arşivleri yerine man sayfalarını ve resmi belgeleri kullan.'); c.showPage(); return
 title=next((t for top,t,w in ls if 65<top<105),f'Exercise {idx:02d}'); c.setFillColor(INK); c.setFont('Georgia53-Bold',16); c.drawString(76,H-96,title)
 if shell:
  c.setFillColor(BOX); c.rect(70,H-134,455,24,fill=1,stroke=0); c.setStrokeColor(GRID); c.rect(70,H-134,455,24,fill=0,stroke=1); c.setFont('Consolas53',8.5); c.setFillColor(MUTED); c.drawString(82,H-125,'Repo içi yol'); c.setFillColor(INK); c.drawString(218,H-125,f'ex{idx:02d}/{FILES[code][idx]}'); body=130
 else:
  allowed='Yok'
  for top,text,w in ls:
   if 168<top<188:
    pos=text.lower().find('fonksiyonlar'); allowed=text[pos+12:].strip() if pos>=0 else text
  x,y,wid,rh=76,H-195,455,21; c.setStrokeColor(INK); c.setLineWidth(.5); c.setFillColor(BOX); c.rect(x,y+rh*3,wid,rh,fill=1,stroke=1); c.setFillColor(white); c.rect(x,y,wid,rh*3,fill=1,stroke=1); c.line(x+142,y,x+142,y+rh*4)
  for n in range(1,4): c.line(x,y+rh*n,x+wid,y+rh*n)
  rows=[('Alan','Gereksinim'),('Repo içi yol',f'ex{idx:02d}/'),('Teslim dosyası',FILES[code][idx]),('İzin verilen fonksiyonlar',allowed or 'Yok')]; c.setFont('Consolas53',8.25); c.setFillColor(INK)
  for n,(a,b) in enumerate(rows):
   yy=y+rh*(3-n)+7; c.drawString(x+6,yy,a)
   if pdfmetrics.stringWidth(b,'Consolas53',8.25)>295:
    cut=b.rfind(',',0,len(b)//2+8); c.drawString(x+148,yy+4,b[:cut+1]); c.drawString(x+148,yy-7,b[cut+1:].strip())
   else: c.drawString(x+148,yy,b)
  body=195
 body_rows=[]
 for top,text,w in ls:
  low=text.lower()
  # Old editions had unsourced generated quips near the bottom of exercise pages.
  # Keep the requirement body only; verified quotations live on page 2 via EASTER.
  if top<body or top>650 or 'teslim klas' in low or low.startswith('teslim:') or 'push yapman' in low or 'kişisel havuz arşivi' in low: continue
  if code=='shell00' and page_no==7 and 'bu görev git okuma' in low: continue
  body_rows.append((top,text,w))
 # Paint complete code blocks before any glyphs. Painting one strip per line
 # used to cover the ascenders of the preceding line on dense prototypes.
 mono_tops=[(top,float(w['size'])) for top,_,w in body_rows if w.get('mono_ratio',0)>=.7]
 groups=[]
 for top,size in mono_tops:
  if not groups or top-groups[-1][-1][0]>20: groups.append([])
  groups[-1].append((top,size))
 for group in groups:
  first_top=group[0][0]; last_top,last_size=group[-1]
  c.setFillColor(BOX); c.rect(70,H-last_top-last_size-7,455,(last_top+last_size+12)-first_top,fill=1,stroke=0)
 for top,text,w in body_rows:
  f=font(w); size=float(w['size']); x=float(w['x0'])
  c.setFillColor(INK); c.setFont(f,size); c.drawString(x,H-top-size,text)
 if code=='shell00' and page_no==7: c.setFillColor(MUTED); c.setFont('Georgia53',9.4); c.drawString(76,560,'• Bu görev Git okuma pratiğidir; çözümünü public shell00 deponun ex04 dizinine ekle.')
 c.showPage()

def build(code):
 TMP.mkdir(parents=True,exist_ok=True); out=TMP/f'{code}.pdf'
 with pdfplumber.open(io.BytesIO(original(code))) as pdf:
  c=canvas.Canvas(str(out),pagesize=A4,pageCompression=1); c.setTitle(f'53 {code.upper()} Subject'); c.setAuthor('53 Education'); intro(c,code)
  for n,p in enumerate(pdf.pages[2:],3): exercise(c,code,p,n)
  c.save()
 (SUBJECTS/f'{code}.pdf').write_bytes(out.read_bytes()); print('updated',code)

def main():
 selected=sys.argv[1:] or list(CONFIG); unknown=[x for x in selected if x not in CONFIG]
 if unknown: raise SystemExit('Bilinmeyen subject: '+', '.join(unknown))
 for code in selected: build(code)
if __name__=='__main__': main()
