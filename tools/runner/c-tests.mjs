import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runSandbox, windowsPathToWsl } from './sandbox.mjs';

const fn = (id, title, file, harness, allowed = [], expected = '') => ({ id, title, file, harness, allowed, expected: Buffer.from(expected) });
const program = (id, title, file, cases, allowed = ['write']) => ({ id, title, file, cases, allowed, program: true });
const header = (id, title, file, harness, cases = [{ args: [], expected: '', name: 'header davranisi' }]) => ({ id, title, file, harness, cases, allowed: [], header: true });
const fail = '#define FAIL(s) do { (void)write(2, s, sizeof(s) - 1); return (1); } while (0)\n';
const stockHeader = `#ifndef FT_STOCK_STR_H\n# define FT_STOCK_STR_H\ntypedef struct s_stock_str\n{\n\tint size;\n\tchar *str;\n\tchar *copy;\n} t_stock_str;\n#endif\n`;
const libftFiles = ['libft_creator.sh', 'ft_putchar.c', 'ft_swap.c', 'ft_putstr.c', 'ft_strlen.c', 'ft_strcmp.c'];
const libftSources = Object.freeze({
  'ft_putchar.c': '#include <unistd.h>\nvoid ft_putchar(char c){(void)write(1,&c,1);}\n',
  'ft_swap.c': 'void ft_swap(int*a,int*b){int t=*a;*a=*b;*b=t;}\n',
  'ft_putstr.c': '#include <unistd.h>\nvoid ft_putstr(char*s){while(*s)(void)write(1,s++,1);}\n',
  'ft_strlen.c': 'int ft_strlen(char*s){int n=0;while(s[n])n++;return n;}\n',
  'ft_strcmp.c': 'int ft_strcmp(char*a,char*b){unsigned char*x=(unsigned char*)a,*y=(unsigned char*)b;while(*x&&*x==*y){x++;y++;}return *x-*y;}\n',
});
const libftHeader = '#ifndef FT_H\n# define FT_H\nvoid ft_putchar(char c);\nvoid ft_swap(int *a, int *b);\nvoid ft_putstr(char *str);\nint ft_strlen(char *str);\nint ft_strcmp(char *s1, char *s2);\n#endif\n';
const libftHarness = `#include <unistd.h>\n${fail}void ft_putchar(char);void ft_swap(int*,int*);void ft_putstr(char*);int ft_strlen(char*);int ft_strcmp(char*,char*);static int sign(int n){return(n>0)-(n<0);}int main(void){int a=-7,b=42;char hi[]={(char)200,0},lo[]={(char)100,0};ft_swap(&a,&b);if(a!=42||b!=-7)FAIL("ft_swap farkli int degerlerini takas edemedi");if(ft_strlen("")!=0||ft_strlen("C09 library")!=11||ft_strlen("abcdefghijklmnopqrstuvwxyz")!=26)FAIL("ft_strlen farkli uzunluklarda hatali");if(sign(ft_strcmp("same","same"))!=0||sign(ft_strcmp("abc","abd"))>=0||sign(ft_strcmp("abd","abc"))<=0||sign(ft_strcmp(hi,lo))<=0)FAIL("ft_strcmp sonuc isareti veya unsigned byte karsilastirmasi hatali");ft_putchar('A');ft_putchar('|');ft_putstr("");ft_putstr("library 53");return 0;}`;

export const cTests = {
  c01: [
    fn('ex00', 'ft_ft', 'ft_ft.c', `#include <unistd.h>\n${fail}void ft_ft(int *); int main(void){int n=-7;ft_ft(&n);if(n!=42)FAIL("pointer degeri 42 olmadi");return 0;}`),
    fn('ex01', 'ft_ultimate_ft', 'ft_ultimate_ft.c', `#include <unistd.h>\n${fail}void ft_ultimate_ft(int *********);int main(void){int n=0;int*p1=&n;int**p2=&p1;int***p3=&p2;int****p4=&p3;int*****p5=&p4;int******p6=&p5;int*******p7=&p6;int********p8=&p7;int*********p9=&p8;ft_ultimate_ft(p9);if(n!=42)FAIL("dokuz pointer seviyesi izlenemedi");return 0;}`),
    fn('ex02', 'ft_swap', 'ft_swap.c', `#include <limits.h>\n#include <unistd.h>\n${fail}void ft_swap(int*,int*);int main(void){int v[]={INT_MIN,-100000,-42,-1,0,1,7,42,100000,INT_MAX};int i=0,j;while(i<10){j=0;while(j<10){int a=v[i],b=v[j];ft_swap(&a,&b);if(a!=v[j]||b!=v[i])FAIL("farkli int ciftleri takas edilmedi");j++;}i++;}return 0;}`),
    fn('ex03', 'ft_div_mod', 'ft_div_mod.c', `#include <limits.h>\n#include <unistd.h>\n${fail}void ft_div_mod(int,int,int*,int*);int main(void){int a[]={INT_MIN,-1001,-42,-1,0,1,42,1001,INT_MAX};int b[]={-97,-7,-2,-1,1,2,7,97};int i=0,j,d,m;while(i<9){j=0;while(j<8){if(!(a[i]==INT_MIN&&b[j]==-1)){d=123;m=456;ft_div_mod(a[i],b[j],&d,&m);if(d!=a[i]/b[j]||m!=a[i]%b[j])FAIL("bolum veya kalan C kuraliyla uyusmuyor");}j++;}i++;}return 0;}`),
    fn('ex04', 'ft_ultimate_div_mod', 'ft_ultimate_div_mod.c', `#include <limits.h>\n#include <unistd.h>\n${fail}void ft_ultimate_div_mod(int*,int*);int main(void){int av[]={INT_MIN,-1001,-42,-1,0,1,42,1001,INT_MAX};int bv[]={-97,-7,-2,-1,1,2,7,97};int i=0,j;while(i<9){j=0;while(j<8){if(!(av[i]==INT_MIN&&bv[j]==-1)){int a=av[i],b=bv[j],q=a/b,r=a%b;ft_ultimate_div_mod(&a,&b);if(a!=q||b!=r)FAIL("bolum veya kalan C kuraliyla uyusmuyor");}j++;}i++;}return 0;}`),
    fn('ex05', 'ft_putstr', 'ft_putstr.c', `#include <unistd.h>\nvoid ft_putstr(char*);int main(void){ft_putstr("");write(1,"|",1);ft_putstr("Merhaba 53");write(1,"|",1);ft_putstr("a\\nb\\t!? 0123456789");write(1,"|",1);ft_putstr("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ");return 0;}`, ['write'], '|Merhaba 53|a\nb\t!? 0123456789|abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'),
    fn('ex06', 'ft_strlen', 'ft_strlen.c', `#include <unistd.h>\n${fail}int ft_strlen(char*);int main(void){char s[514];int n=0,i;while(n<=512){i=0;while(i<n){s[i]=(char)(33+(i*37)%90);i++;}s[n]=0;s[n+1]='X';if(ft_strlen(s)!=n||s[n+1]!='X')FAIL("0 ile 512 arasinda metin uzunlugu");n++;}return 0;}`),
    fn('ex07', 'ft_rev_int_tab', 'ft_rev_int_tab.c', `#include <limits.h>\n#include <unistd.h>\n${fail}void ft_rev_int_tab(int*,int);int main(void){int a[68],copy[66];int n=0,i;while(n<=66){a[0]=INT_MIN;a[n+1]=INT_MAX;i=0;while(i<n){a[i+1]=(i*7919-n*97)^0x5a5a;copy[i]=a[i+1];i++;}ft_rev_int_tab(a+1,n);i=0;while(i<n){if(a[i+1]!=copy[n-1-i])FAIL("cift veya tek uzunlukta ters cevirme");i++;}if(a[0]!=INT_MIN||a[n+1]!=INT_MAX)FAIL("dizi siniri disina yazildi");n++;}return 0;}`),
    fn('ex08', 'ft_sort_int_tab', 'ft_sort_int_tab.c', `#include <limits.h>\n#include <unistd.h>\n${fail}void ft_sort_int_tab(int*,int);int main(void){int a[68];int n=0,i;while(n<=66){a[0]=INT_MIN;a[n+1]=INT_MAX;i=0;while(i<n){a[i+1]=((i*7919+n*104729)%2001)-1000;if(i%9==0)a[i+1]=7;i++;}ft_sort_int_tab(a+1,n);i=1;while(i<n){if(a[i]>a[i+1])FAIL("dizi artan sirada degil");i++;}if(a[0]!=INT_MIN||a[n+1]!=INT_MAX)FAIL("dizi siniri disina yazildi");n++;}return 0;}`),
  ],
  c02: [
    fn('ex00', 'ft_strcpy', 'ft_strcpy.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strcpy(char*,char*);int main(void){char src[][64]={"","a","hello","with spaces and 0123456789","abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"};char d[80];int k=0,i;while(k<5){memset(d,'@',sizeof d);if(ft_strcpy(d+3,src[k])!=d+3||strcmp(d+3,src[k]))FAIL("icerik veya donus adresi");i=0;while(i<3){if(d[i]!='@')FAIL("hedefin oncesine yazildi");i++;}if(d[4+strlen(src[k])]!='@')FAIL("null sonrasina yazildi");k++;}return 0;}`),
    fn('ex01', 'ft_strncpy', 'ft_strncpy.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strncpy(char*,char*,unsigned int);int main(void){char src[][32]={"","a","abc","abcdefghijklmno"};char d[40],e[40];unsigned int k=0,n;while(k<4){n=0;while(n<=20){memset(d,'@',sizeof d);memset(e,'@',sizeof e);strncpy(e+3,src[k],n);if(ft_strncpy(d+3,src[k],n)!=d+3||memcmp(d,e,sizeof d))FAIL("n siniri, null doldurma veya donus adresi");n++;}k++;}return 0;}`),
    fn('ex02', 'ft_str_is_alpha', 'ft_str_is_alpha.c', `#include <unistd.h>\n${fail}int ft_str_is_alpha(char*);int main(void){char s[2]={0,0};int c=1;if(ft_str_is_alpha("")!=1)FAIL("bos metin 1 olmali");while(c<128){s[0]=(char)c;if((ft_str_is_alpha(s)!=0)!=((c>='A'&&c<='Z')||(c>='a'&&c<='z')))FAIL("ASCII harf siniflandirmasi");c++;}if(!ft_str_is_alpha("AzBy")||ft_str_is_alpha("abc1"))FAIL("cok karakterli metin");return 0;}`),
    fn('ex03', 'ft_str_is_numeric', 'ft_str_is_numeric.c', `#include <unistd.h>\n${fail}int ft_str_is_numeric(char*);int main(void){char s[2]={0,0};int c=1;if(ft_str_is_numeric("")!=1)FAIL("bos metin 1 olmali");while(c<128){s[0]=(char)c;if((ft_str_is_numeric(s)!=0)!=(c>='0'&&c<='9'))FAIL("ASCII rakam siniflandirmasi");c++;}if(!ft_str_is_numeric("0123456789")||ft_str_is_numeric("42a"))FAIL("cok karakterli metin");return 0;}`),
    fn('ex04', 'ft_str_is_lowercase', 'ft_str_is_lowercase.c', `#include <unistd.h>\n${fail}int ft_str_is_lowercase(char*);int main(void){char s[2]={0,0};int c=1;if(ft_str_is_lowercase("")!=1)FAIL("bos metin 1 olmali");while(c<128){s[0]=(char)c;if((ft_str_is_lowercase(s)!=0)!=(c>='a'&&c<='z'))FAIL("ASCII kucuk harf siniflandirmasi");c++;}if(!ft_str_is_lowercase("azby")||ft_str_is_lowercase("abcA"))FAIL("cok karakterli metin");return 0;}`),
    fn('ex05', 'ft_str_is_uppercase', 'ft_str_is_uppercase.c', `#include <unistd.h>\n${fail}int ft_str_is_uppercase(char*);int main(void){char s[2]={0,0};int c=1;if(ft_str_is_uppercase("")!=1)FAIL("bos metin 1 olmali");while(c<128){s[0]=(char)c;if((ft_str_is_uppercase(s)!=0)!=(c>='A'&&c<='Z'))FAIL("ASCII buyuk harf siniflandirmasi");c++;}if(!ft_str_is_uppercase("AZBY")||ft_str_is_uppercase("ABCa"))FAIL("cok karakterli metin");return 0;}`),
    fn('ex06', 'ft_str_is_printable', 'ft_str_is_printable.c', `#include <unistd.h>\n${fail}int ft_str_is_printable(char*);int main(void){char s[2]={0,0};int c=1;if(ft_str_is_printable("")!=1)FAIL("bos metin 1 olmali");while(c<128){s[0]=(char)c;if((ft_str_is_printable(s)!=0)!=(c>=32&&c<=126))FAIL("ASCII yazdirilabilir araligi");c++;}if(!ft_str_is_printable(" ~!Az09")||ft_str_is_printable("ok\\n"))FAIL("cok karakterli metin");return 0;}`),
    fn('ex07', 'ft_strupcase', 'ft_strupcase.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strupcase(char*);int main(void){char s[128],e[128];int c=1,i=0;while(c<127){s[i]=(char)c;e[i]=(char)((c>='a'&&c<='z')?c-32:c);i++;c++;}s[i]=0;e[i]=0;if(ft_strupcase(s)!=s||memcmp(s,e,sizeof s))FAIL("ASCII donusumu veya donus adresi");return 0;}`),
    fn('ex08', 'ft_strlowcase', 'ft_strlowcase.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strlowcase(char*);int main(void){char s[128],e[128];int c=1,i=0;while(c<127){s[i]=(char)c;e[i]=(char)((c>='A'&&c<='Z')?c+32:c);i++;c++;}s[i]=0;e[i]=0;if(ft_strlowcase(s)!=s||memcmp(s,e,sizeof s))FAIL("ASCII donusumu veya donus adresi");return 0;}`),
    fn('ex09', 'ft_strcapitalize', 'ft_strcapitalize.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strcapitalize(char*);int main(void){char s[][96]={"","SALUT","salut, comment tu vas ? 42mots quarante-deux; cinquante+et+un","a_B.c/D-e+F 9LIVES x9Y","123ABC abc123DEF"};char*e[]={"","Salut","Salut, Comment Tu Vas ? 42mots Quarante-Deux; Cinquante+Et+Un","A_B.C/D-E+F 9lives X9y","123abc Abc123def"};int i=0;while(i<5){if(ft_strcapitalize(s[i])!=s[i]||strcmp(s[i],e[i]))FAIL("alfanumerik kelime basi ve kucuk harf kurali");i++;}return 0;}`),
    fn('ex10', 'ft_strlcpy', 'ft_strlcpy.c', `#include <string.h>\n#include <unistd.h>\n${fail}unsigned int ft_strlcpy(char*,char*,unsigned int);int main(void){char src[][32]={"","a","abcdef","0123456789abcdefghij"};char d[40],e[40];unsigned int k=0,n,len,i;while(k<4){len=(unsigned int)strlen(src[k]);n=0;while(n<=24){memset(d,'@',sizeof d);memset(e,'@',sizeof e);if(n){i=0;while(i+1<n&&src[k][i]){e[3+i]=src[k][i];i++;}e[3+i]=0;}if(ft_strlcpy(d+3,src[k],n)!=len||memcmp(d,e,sizeof d))FAIL("dstsize siniri, null sonlandirma veya donus uzunlugu");n++;}k++;}return 0;}`),
    fn('ex11', 'ft_putstr_non_printable', 'ft_putstr_non_printable.c', `#include <unistd.h>\nvoid ft_putstr_non_printable(char*);int main(void){char a[128];int i=1;while(i<128){a[i-1]=(char)i;i++;}a[127]=0;ft_putstr_non_printable(a);write(1,"|",1);ft_putstr_non_printable("");return 0;}`, ['write'], Buffer.concat([Buffer.from(Array.from({ length: 127 }, (_, i) => i + 1).flatMap((byte) => byte >= 32 && byte <= 126 ? [byte] : [...Buffer.from(`\\${byte.toString(16).padStart(2, '0')}`)])), Buffer.from('|')])),
  ],
  c03: [
    fn('ex00', 'ft_strcmp', 'ft_strcmp.c', `#include <string.h>\n#include <unistd.h>\n${fail}int ft_strcmp(char*,char*);static int sg(int n){return (n>0)-(n<0);}int main(void){char a[][32]={"","a","abc","abd","same prefix","same prefix!","z"};char b[][32]={"","","abd","abc","same prefix!","same prefix","A"};int i=0;while(i<7){if(sg(ft_strcmp(a[i],b[i]))!=sg(strcmp(a[i],b[i])))FAIL("strcmp icin yalnizca isaret sozlesmesi");i++;}char hi1[]={(char)200,0},hi2[]={(char)100,0};if(sg(ft_strcmp(hi1,hi2))!=sg(strcmp(hi1,hi2)))FAIL("baytlar unsigned char olarak karsilastirilmali");return 0;}`),
    fn('ex01', 'ft_strncmp', 'ft_strncmp.c', `#include <string.h>\n#include <unistd.h>\n${fail}int ft_strncmp(char*,char*,unsigned int);static int sg(int n){return (n>0)-(n<0);}int main(void){char a[][32]={"","a","abc","abd","same prefix","same prefix!","z"};char b[][32]={"","","abd","abc","same prefix!","same prefix","A"};unsigned int i=0,n;while(i<7){n=0;while(n<=20){if(sg(ft_strncmp(a[i],b[i],n))!=sg(strncmp(a[i],b[i],n)))FAIL("strncmp n siniri veya sonuc isareti");n++;}i++;}char hi1[]={(char)200,0},hi2[]={(char)100,0};if(sg(ft_strncmp(hi1,hi2,1))!=sg(strncmp(hi1,hi2,1)))FAIL("baytlar unsigned char olarak karsilastirilmali");return 0;}`),
    fn('ex02', 'ft_strcat', 'ft_strcat.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strcat(char*,char*);int main(void){char left[][32]={"","a","prefix ","0123456789"};char right[][32]={"","Z","with spaces","abcdefghij"};char d[80],e[80];int i=0,j;while(i<4){j=0;while(j<4){memset(d,'@',sizeof d);memset(e,'@',sizeof e);strcpy(d+2,left[i]);strcpy(e+2,left[i]);strcat(e+2,right[j]);if(ft_strcat(d+2,right[j])!=d+2||memcmp(d,e,sizeof d))FAIL("birlestirme, null veya donus adresi");j++;}i++;}return 0;}`),
    fn('ex03', 'ft_strncat', 'ft_strncat.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strncat(char*,char*,unsigned int);int main(void){char left[][24]={"","a","prefix ","0123456789"};char right[][24]={"","Z","with spaces","abcdefghij"};char d[80],e[80];unsigned int i=0,j,n;while(i<4){j=0;while(j<4){n=0;while(n<=16){memset(d,'@',sizeof d);memset(e,'@',sizeof e);strcpy(d+2,left[i]);strcpy(e+2,left[i]);strncat(e+2,right[j],n);if(ft_strncat(d+2,right[j],n)!=d+2||memcmp(d,e,sizeof d))FAIL("strncat n siniri, null veya donus adresi");n++;}j++;}i++;}return 0;}`),
    fn('ex04', 'ft_strstr', 'ft_strstr.c', `#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strstr(char*,char*);int main(void){char hay[][48]={"","a","one two two","aaaab","abababab","needle at end needle"};char needle[][16]={"","a","two","aab","baba","needle"};int i=0,j;while(i<6){j=0;while(j<6){char*r1=ft_strstr(hay[i],needle[j]);char*r2=strstr(hay[i],needle[j]);if((r1==0)!=(r2==0)||(r1&&r1-hay[i]!=r2-hay[i]))FAIL("ilk alt metin eslesmesi veya bos needle");j++;}i++;}return 0;}`),
    fn('ex05', 'ft_strlcat', 'ft_strlcat.c', `#include <string.h>\n#include <unistd.h>\n${fail}unsigned int ft_strlcat(char*,char*,unsigned int);static unsigned int ref(char*d,char*s,unsigned int z){unsigned int dl=0,sl=(unsigned int)strlen(s),i=0;while(dl<z&&d[dl])dl++;if(dl==z)return z+sl;while(s[i]&&dl+i+1<z){d[dl+i]=s[i];i++;}d[dl+i]=0;return dl+sl;}int main(void){char left[][24]={"","a","abcdef","0123456789"};char right[][24]={"","Z","with spaces","abcdefghij"};char d[64],e[64];unsigned int i=0,j,z;while(i<4){j=0;while(j<4){z=0;while(z<=24){memset(d,'@',sizeof d);memset(e,'@',sizeof e);strcpy(d+2,left[i]);strcpy(e+2,left[i]);unsigned int expected=ref(e+2,right[j],z);if(ft_strlcat(d+2,right[j],z)!=expected||memcmp(d,e,sizeof d))FAIL("dstsize siniri, icerik veya donus uzunlugu");z++;}j++;}i++;}return 0;}`),
  ],
  c04: [
    fn('ex00', 'ft_strlen', 'ft_strlen.c', `#include <unistd.h>\n${fail}int ft_strlen(char*);int main(void){char s[1026];int n=0,i;while(n<=1024){i=0;while(i<n){s[i]=(char)(33+(i*53)%90);i++;}s[n]=0;s[n+1]='X';if(ft_strlen(s)!=n||s[n+1]!='X')FAIL("0 ile 1024 arasinda metin uzunlugu");n++;}return 0;}`),
    fn('ex01', 'ft_putstr', 'ft_putstr.c', `void ft_putstr(char*);int main(void){ft_putstr("");ft_putstr("C04\\nready");ft_putstr("| !? 0123456789 abc XYZ\\t");return 0;}`, ['write'], 'C04\nready| !? 0123456789 abc XYZ\t'),
    fn('ex02', 'ft_putnbr', 'ft_putnbr.c', `#include <limits.h>\n#include <unistd.h>\nvoid ft_putnbr(int);static void m(void){write(1,"|",1);}int main(void){ft_putnbr(INT_MIN);m();ft_putnbr(-1000000000);m();ft_putnbr(-1001);m();ft_putnbr(-42);m();ft_putnbr(-10);m();ft_putnbr(-1);m();ft_putnbr(0);m();ft_putnbr(1);m();ft_putnbr(10);m();ft_putnbr(42);m();ft_putnbr(1001);m();ft_putnbr(1000000000);m();ft_putnbr(INT_MAX);return 0;}`, ['write'], '-2147483648|-1000000000|-1001|-42|-10|-1|0|1|10|42|1001|1000000000|2147483647'),
    fn('ex03', 'ft_atoi', 'ft_atoi.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_atoi(char*);int main(void){struct T{char*s;int n;}t[]={{"",0},{"0",0},{"42",42},{"+42",42},{"-42",-42},{"  \\t\\n\\v\\f\\r42",42},{"---+--+1234ab567",-1234},{"+-+-42",42},{"++++42",42},{"----42",42},{"--+-42",-42},{"abc",0},{"  +--abc",0},{"00123",123},{"12 34",12},{"-2147483648",INT_MIN},{"2147483647",INT_MAX}};unsigned int i=0;while(i<sizeof(t)/sizeof(t[0])){if(ft_atoi(t[i].s)!=t[i].n)FAIL("Piscine bosluk, coklu isaret veya ilk rakam dizisi kurali");i++;}return 0;}`),
  ],
  c05: [
    fn('ex00', 'ft_iterative_factorial', 'ft_iterative_factorial.c', `#include <unistd.h>\n${fail}int ft_iterative_factorial(int);int main(void){int e[]={1,1,2,6,24,120,720,5040,40320,362880,3628800,39916800,479001600};int n=-4;if(ft_iterative_factorial(n)!=0)FAIL("negatif sayi 0 olmali");while(n<0){if(ft_iterative_factorial(n)!=0)FAIL("negatif sayi 0 olmali");n++;}n=0;while(n<=12){if(ft_iterative_factorial(n)!=e[n])FAIL("0 ile 12 faktoriyel");n++;}return 0;}`),
    fn('ex01', 'ft_recursive_factorial', 'ft_recursive_factorial.c', `#include <unistd.h>\n${fail}int ft_recursive_factorial(int);int main(void){int e[]={1,1,2,6,24,120,720,5040,40320,362880,3628800,39916800,479001600};int n=-4;while(n<0){if(ft_recursive_factorial(n)!=0)FAIL("negatif sayi 0 olmali");n++;}n=0;while(n<=12){if(ft_recursive_factorial(n)!=e[n])FAIL("0 ile 12 faktoriyel");n++;}return 0;}`),
    fn('ex02', 'ft_iterative_power', 'ft_iterative_power.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_iterative_power(int,int);int main(void){int b=-10,p;long long e;if(ft_iterative_power(2,-1)!=0||ft_iterative_power(2,-7)!=0)FAIL("negatif us 0 olmali");while(b<=10){p=0;e=1;while(p<=10){if(e>=INT_MIN&&e<=INT_MAX&&ft_iterative_power(b,p)!=(int)e)FAIL("tasma olmayan taban ve us kombinasyonu");e*=b;p++;}b++;}return 0;}`),
    fn('ex03', 'ft_recursive_power', 'ft_recursive_power.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_recursive_power(int,int);int main(void){int b=-10,p;long long e;if(ft_recursive_power(2,-1)!=0||ft_recursive_power(2,-7)!=0)FAIL("negatif us 0 olmali");while(b<=10){p=0;e=1;while(p<=10){if(e>=INT_MIN&&e<=INT_MAX&&ft_recursive_power(b,p)!=(int)e)FAIL("tasma olmayan taban ve us kombinasyonu");e*=b;p++;}b++;}return 0;}`),
    fn('ex04', 'ft_fibonacci', 'ft_fibonacci.c', `#include <unistd.h>\n${fail}int ft_fibonacci(int);static int ref(int n){int a=0,b=1,t;if(n<0)return -1;while(n--){t=a+b;a=b;b=t;}return a;}int main(void){int n=-8;while(n<=20){if(ft_fibonacci(n)!=ref(n))FAIL("negatif index veya 0 ile 20 Fibonacci dizisi");n++;}return 0;}`),
    fn('ex05', 'ft_sqrt', 'ft_sqrt.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_sqrt(int);static int ref(int n){int i=1;if(n<=0)return 0;while(i<=n/i){if(i*i==n)return i;i++;}return 0;}int main(void){int n=-10;while(n<=10000){if(ft_sqrt(n)!=ref(n))FAIL("negatif, kare ve kare olmayan sayilar");n++;}if(ft_sqrt(2147395600)!=46340||ft_sqrt(INT_MAX)!=0)FAIL("int ust siniri ve tasmasiz kontrol");return 0;}`),
    fn('ex06', 'ft_is_prime', 'ft_is_prime.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_is_prime(int);static int ref(int n){int i=2;if(n<2)return 0;while(i<=n/i){if(n%i==0)return 0;i++;}return 1;}int main(void){int n=-20;while(n<=10000){if((ft_is_prime(n)!=0)!=ref(n))FAIL("asal ve asal olmayan sayilar");n++;}int v[]={7919,104729,2147483646,INT_MAX};int i=0;while(i<4){if((ft_is_prime(v[i])!=0)!=ref(v[i]))FAIL("buyuk sayi veya int siniri");i++;}return 0;}`),
    fn('ex07', 'ft_find_next_prime', 'ft_find_next_prime.c', `#include <limits.h>\n#include <unistd.h>\n${fail}int ft_find_next_prime(int);static int prime(int n){int i=2;if(n<2)return 0;while(i<=n/i){if(n%i==0)return 0;i++;}return 1;}static int ref(int n){if(n<2)n=2;while(!prime(n))n++;return n;}int main(void){int n=-50;while(n<=2000){if(ft_find_next_prime(n)!=ref(n))FAIL("verilen sayiya esit veya buyuk ilk asal");n++;}if(ft_find_next_prime(7900)!=7901||ft_find_next_prime(104700)!=104701||ft_find_next_prime(INT_MAX)!=INT_MAX)FAIL("buyuk sayi veya int siniri");return 0;}`),
  ],
  c06: [
    program('ex00', 'ft_print_program_name', 'ft_print_program_name.c', [
      { args: [], expected: '/input/program\n', name: 'program adini yazdirma' },
    ]),
    program('ex01', 'ft_print_params', 'ft_print_params.c', [
      { args: [], expected: '', name: 'parametresiz calisma' },
      { args: ['one', 'two words', '', '42'], expected: 'one\ntwo words\n\n42\n', name: 'tum parametreleri sirayla yazdirma' },
      { args: ['Z', '!@#', 'abcdefghijklmnopqrstuvwxyz', '0', '-42'], expected: 'Z\n!@#\nabcdefghijklmnopqrstuvwxyz\n0\n-42\n', name: 'icerigi degistirmeden satir satir yazdirma' },
    ]),
    program('ex02', 'ft_rev_params', 'ft_rev_params.c', [
      { args: [], expected: '', name: 'parametresiz calisma' },
      { args: ['one', 'two words', '', '42'], expected: '42\n\ntwo words\none\n', name: 'parametreleri ters sirada yazdirma' },
      { args: ['Z', '!@#', 'abcdefghijklmnopqrstuvwxyz', '0', '-42'], expected: '-42\n0\nabcdefghijklmnopqrstuvwxyz\n!@#\nZ\n', name: 'icerigi degistirmeden ters sirada yazdirma' },
    ]),
  ],
  c07: [
    fn('ex00', 'ft_strdup', 'ft_strdup.c', `#include <stdlib.h>\n#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strdup(char*);int main(void){char src[][96]={"","a","hello","with spaces and 0123456789","abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ","line1\\nline2\\t!"};int i=0;while(i<6){char*d=ft_strdup(src[i]);if(!d||d==src[i]||strcmp(d,src[i]))FAIL("ayri allocation veya tam kopya");if(src[i][0]){char old=src[i][0];d[0]=(char)(old^1);if(src[i][0]!=old)FAIL("kaynak ve kopya ayni bellekte");}free(d);i++;}return 0;}`, ['malloc']),
    fn('ex01', 'ft_range', 'ft_range.c', `#include <stdlib.h>\n#include <unistd.h>\n${fail}int*ft_range(int,int);int main(void){int min=-20,max,i;while(min<=20){max=-20;while(max<=20){int*r=ft_range(min,max);if(min>=max){if(r!=0)FAIL("min max esit veya tersken NULL olmali");}else{if(!r)FAIL("gecerli aralik allocation basarisiz");i=0;while(i<max-min){if(r[i]!=min+i)FAIL("min dahil max haric aralik");i++;}free(r);}max++;}min++;}int*r=ft_range(-1000,1000);if(!r||r[0]!=-1000||r[1999]!=999)FAIL("daha uzun negatif-pozitif aralik");free(r);return 0;}`, ['malloc']),
    fn('ex02', 'ft_ultimate_range', 'ft_ultimate_range.c', `#include <stdlib.h>\n#include <unistd.h>\n${fail}int ft_ultimate_range(int**,int,int);int main(void){int min=-20,max,i,*r;while(min<=20){max=-20;while(max<=20){r=(int*)1;int n=ft_ultimate_range(&r,min,max);if(min>=max){if(n!=0||r!=0)FAIL("bos aralikta sonuc 0 ve pointer NULL olmali");}else{if(n!=max-min||!r)FAIL("donus uzunlugu veya allocation");i=0;while(i<n){if(r[i]!=min+i)FAIL("min dahil max haric aralik");i++;}free(r);}max++;}min++;}return 0;}`, ['malloc']),
    fn('ex03', 'ft_strjoin', 'ft_strjoin.c', `#include <stdlib.h>\n#include <string.h>\n#include <unistd.h>\n${fail}char*ft_strjoin(int,char**,char*);static int check(int n,char**s,char*sep,char*e){char*r=ft_strjoin(n,s,sep);if(!r||strcmp(r,e)){free(r);return 1;}free(r);return 0;}int main(void){char*a[]={"one","","three"};char*b[]={"","",""};char*c[]={"a","b","c","d","e"};if(check(3,a,"--","one----three")||check(1,a,"sep","one")||check(3,b,",",",,")||check(5,c,"","abcde")||check(5,c," / ","a / b / c / d / e")||check(0,a,",",""))FAIL("boyut, ayirici veya bos eleman kurali");return 0;}`, ['malloc']),
  ],
  c08: [
    header('ex00', 'ft.h', 'ft.h', `#include <string.h>\n#include <unistd.h>\n#include "ft.h"\n${fail}void ft_putchar(char c){(void)c;}void ft_swap(int*a,int*b){int t=*a;*a=*b;*b=t;}void ft_putstr(char*s){(void)s;}int ft_strlen(char*s){return (int)strlen(s);}int ft_strcmp(char*a,char*b){return strcmp(a,b);}int main(void){int a=21,b=42;void(*p0)(char)=ft_putchar;void(*p1)(int*,int*)=ft_swap;void(*p2)(char*)=ft_putstr;int(*p3)(char*)=ft_strlen;int(*p4)(char*,char*)=ft_strcmp;p0('x');p1(&a,&b);p2("53");if(a!=42||b!=21||p3("C08")!=3||p4("a","b")>=0)FAIL("prototipler beklenen imzalarla kullanilamiyor");return 0;}`),
    header('ex01', 'ft_boolean.h', 'ft_boolean.h', `#include "ft_boolean.h"\nstatic void ft_putstr(char*str){while(*str)write(1,str++,1);}\nstatic t_bool ft_is_even(int nbr){return EVEN(nbr);}\nint main(int argc,char**argv){int n=1;(void)argv;if(TRUE!=1||FALSE!=0||SUCCESS!=0)return 2;if(!ft_is_even(-4)||ft_is_even(3)||!EVEN(1 + 1)||EVEN(n + 2))return 3;ft_putstr(EVEN(argc - 1)?EVEN_MSG:ODD_MSG);return SUCCESS;}`, [
      { args: [], expected: 'I have an even number of arguments.\n', name: 'sifir kullanici argumani ve makro sabitleri' },
      { args: ['one'], expected: 'I have an odd number of arguments.\n', name: 'bir kullanici argumani' },
      { args: ['one', 'two'], expected: 'I have an even number of arguments.\n', name: 'iki kullanici argumani' },
      { args: ['one', 'two', 'three'], expected: 'I have an odd number of arguments.\n', name: 'uc kullanici argumani' },
    ]),
    header('ex02', 'ft_abs.h', 'ft_abs.h', `#include <unistd.h>\n#include "ft_abs.h"\n${fail}int main(void){int n=-9;if(ABS(-42)!=42||ABS(0)!=0||ABS(73)!=73||ABS(-3 - 4)!=7||ABS(3 - 7)!=4||ABS(n)!=9)FAIL("ABS isaret veya ifade onceligi hatali");return 0;}`),
    header('ex03', 'ft_point.h', 'ft_point.h', `#include <unistd.h>\n#include "ft_point.h"\n${fail}int main(void){t_point point;struct s_point second;point.x=42;point.y=21;second.x=-7;second.y=9;if(point.x!=42||point.y!=21||second.x!=-7||second.y!=9||sizeof(t_point)!=sizeof(int)*2)FAIL("s_point alanlari veya t_point typedef hatali");return 0;}`),
    {
      ...fn('ex04', 'ft_strs_to_tab', 'ft_strs_to_tab.c', `#include <stddef.h>\n#include <stdlib.h>\n#include <string.h>\n#include <unistd.h>\n#include "ft_stock_str.h"\n${fail}struct s_stock_str*ft_strs_to_tab(int,char**);static int calls;static int live;static int fail_at;void*__real_malloc(size_t);void __real_free(void*);void*__wrap_malloc(size_t n){void*p;calls++;if(fail_at==calls)return 0;p=__real_malloc(n);if(p)live++;return p;}void __wrap_free(void*p){if(p){live--;__real_free(p);}}static void reset(int failure){calls=0;live=0;fail_at=failure;}static void release(t_stock_str*t,int n){int i=0;while(i<n)free(t[i++].copy);free(t);}int main(void){char a[]="",b[]="a",c[]="hello 53",d[]="line1\\tline2";char*av[]={a,b,c,d};int i,successful_calls;reset(0);t_stock_str*t=ft_strs_to_tab(4,av);if(!t)FAIL("gecerli girdi NULL dondurdu");i=0;while(i<4){if(t[i].str!=av[i]||t[i].size!=(int)strlen(av[i])||!t[i].copy||t[i].copy==av[i]||strcmp(t[i].copy,av[i]))FAIL("boyut, kaynak adresi veya bagimsiz kopya hatali");if(t[i].size){char original=av[i][0];t[i].copy[0]^=1;if(av[i][0]!=original)FAIL("copy kaynakla ayni bellegi kullaniyor");}i++;}if(t[4].str!=0)FAIL("sonlandirici kaydin str alani NULL degil");successful_calls=calls;release(t,4);if(live!=0)FAIL("basarili sonuc serbest birakilamiyor");i=1;while(i<=successful_calls){reset(i);t=ft_strs_to_tab(4,av);if(t!=0)FAIL("malloc hatasinda NULL donmedi");if(live!=0)FAIL("malloc hatasinda onceki alanlar serbest birakilmadi");i++;}reset(0);t=ft_strs_to_tab(0,av);if(!t||t[0].str!=0)FAIL("ac sifir icin sonlandirici dizi uretilmedi");release(t,0);if(live!=0)FAIL("bos sonuc serbest birakilamiyor");return 0;}`, ['malloc', 'free']),
      supportFiles: { 'ft_stock_str.h': stockHeader },
      linkFlags: ['-Wl,--wrap=malloc', '-Wl,--wrap=free'],
    },
    {
      ...fn('ex05', 'ft_show_tab', 'ft_show_tab.c', `#include "ft_stock_str.h"\nvoid ft_show_tab(struct s_stock_str*);int main(void){t_stock_str tab[]={{0,"",""},{5,"hello","HELLO"},{10,"0123456789","abcdefghij"},{42,"forty-two","copy-value"},{0,0,0}};ft_show_tab(tab);return 0;}`, ['write'], '\n0\n\nhello\n5\nHELLO\n0123456789\n10\nabcdefghij\nforty-two\n42\ncopy-value\n'),
      supportFiles: { 'ft_stock_str.h': stockHeader },
    },
  ],
  c09: [
    { id: 'ex00', title: 'libft', file: 'libft_creator.sh', files: libftFiles, allowed: ['write'], kind: 'libft-script' },
    { id: 'ex01', title: 'Makefile', file: 'Makefile', allowed: [], kind: 'makefile' },
    fn('ex02', 'ft_split', 'ft_split.c', `#include <stdlib.h>\n#include <string.h>\n#include <unistd.h>\n${fail}char**ft_split(char*,char*);static int check(char*input,char*charset,char**expected,int count){char before[640];char**out;int i=0,j;if(strlen(input)>=sizeof(before))return 1;strcpy(before,input);out=ft_split(input,charset);if(!out)return 1;while(i<count){if(!out[i]||strcmp(out[i],expected[i])||!out[i][0])return 1;i++;}if(out[count]!=0||strcmp(input,before))return 1;i=0;while(i<count){if(out[i][0]){out[i][0]^=1;if(strcmp(input,before))return 1;j=0;while(j<count){if(j!=i&&strcmp(out[j],expected[j]))return 1;j++;}out[i][0]^=1;}i++;}i=0;while(i<count)free(out[i++]);free(out);return strcmp(input,before)!=0;}int main(void){char a[]="",b[]=",,,",c[]="hello",d[]="  one,,two;three ",e[]="a--b---c",f[]="::alpha\\tbeta::gamma",g[]="same,same",large[513];char*none[]={0};char*one[]={"hello",0};char*three[]={"one","two","three",0};char*dashes[]={"a","b","c",0};char*mixed[]={"alpha","beta","gamma",0};char*twice[]={"same","same",0};char*literal[]={"read","only",0};int i=0;while(i<128){large[i*4]='|';large[i*4+1]='x';large[i*4+2]=(char)('a'+i%26);large[i*4+3]=';';i++;}large[512]=0;if(check(a,",",none,0)||check(b,",",none,0)||check(c,"",one,1)||check(d," ,;",three,3)||check(e,"-",dashes,3)||check(f,":\\t",mixed,3)||check(g,",",twice,2)||check((char*)"read::only",":",literal,2))FAIL("ayirici kumesi, salt okunur girdi, bagimsiz kelimeler veya kelime sirasi hatali");char**out=ft_split(large,"|;");if(!out)FAIL("uzun girdide allocation basarisiz");i=0;while(i<128){char expected[3]={'x',(char)('a'+i%26),0};if(!out[i]||strcmp(out[i],expected))FAIL("uzun girdide kelime sinirlari hatali");free(out[i]);i++;}if(out[128]!=0)FAIL("sonlandirici NULL elemani eksik");free(out);return 0;}`, ['malloc']),
  ],
};

function clean(value, directory) {
  return value.toString('utf8').replaceAll(windowsPathToWsl(directory), '<teslim>').replaceAll(directory, '<teslim>').trim().slice(0, 1800);
}

function result(exercise, start, passed, stage, message = '') {
  return { id: exercise.id, title: exercise.title, status: passed ? 'passed' : 'failed', stage, message, durationMs: Date.now() - start };
}

async function compileObject(exercise, directory) {
  const flags = ['-std=c17', '-Wall', '-Wextra', '-Werror', '-fno-stack-protector'];
  const compiled = await runSandbox(directory, ['/usr/bin/gcc', ...flags, '-c', '/input/' + exercise.file, '-o', '/input/student.o'], { writable: true, seconds: 8, memory: 512 });
  if (compiled.code !== 0) return { error: clean(compiled.stderr, directory) || 'Derleme basarisiz.' };
  const symbols = await runSandbox(directory, ['/usr/bin/nm', '-u', '/input/student.o']);
  const ignored = new Set(['_GLOBAL_OFFSET_TABLE_', ...exercise.allowed]);
  const unknown = symbols.stdout.toString('utf8').split(/\r?\n/u).map((line) => line.trim().split(/\s+/u).at(-1)).filter((name) => name && !ignored.has(name));
  if (symbols.code !== 0 || unknown.length) return { rules: unknown.length ? `Izin verilmeyen cagri: ${unknown.join(', ')}` : 'Kullanilan fonksiyonlar dogrulanamadi.' };
  return { flags };
}

async function execute(exercise, directory, args = []) {
  const run = await runSandbox(directory, ['/input/program', ...args], { seconds: 8, memory: 512 });
  if (run.timedOut || [124, 137].includes(run.code)) return { error: 'Program sure sinirini asti.', stage: 'runtime' };
  if (run.outputLimited) return { error: 'Program izin verilenden fazla cikti uretti.', stage: 'runtime' };
  if (run.code !== 0) {
    const diagnostic = clean(run.stderr, directory);
    return { error: diagnostic || `Program ${run.code} koduyla kapandi.`, stage: run.code === 1 && diagnostic ? 'output' : 'runtime' };
  }
  return { stdout: run.stdout };
}

async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function listFiles(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) files.push(`${relative} (symlink)`);
    else if (entry.isDirectory()) files.push(...await listFiles(join(directory, entry.name), relative));
    else files.push(relative);
  }
  return files.sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

async function verifyExactFiles(exercise, directory, start, expected, phase) {
  const actual = await listFiles(directory);
  const wanted = [...expected].sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
  const extra = actual.filter((name) => !wanted.includes(name));
  const missing = wanted.filter((name) => !actual.includes(name));
  if (extra.length || missing.length) {
    const details = [extra.length ? `fazla: ${extra.join(', ')}` : '', missing.length ? `eksik: ${missing.join(', ')}` : ''].filter(Boolean).join('; ');
    return result(exercise, start, false, 'rules', `${phase} sonrasında dosya düzeni hatalı (${details}).`);
  }
  return null;
}

async function verifyMakeInputs(exercise, directory, start, source) {
  const fixtures = new Map([
    ['Makefile', source],
    ['includes/ft.h', Buffer.from(libftHeader)],
    ...Object.entries(libftSources).map(([name, contents]) => [`srcs/${name}`, Buffer.from(contents)]),
    ['srcs/do_not_compile.c', Buffer.from('void cwork_do_not_compile(void){}\n')],
  ]);
  for (const [name, expected] of fixtures) {
    try {
      if (!(await readFile(join(directory, ...name.split('/')))).equals(expected))
        return result(exercise, start, false, 'rules', `Makefile test girdisini değiştirdi: ${name}`);
    } catch {
      return result(exercise, start, false, 'rules', `Makefile test girdisini sildi veya erişilemez yaptı: ${name}`);
    }
  }
  return null;
}

async function inspectLibft(exercise, directory, start) {
  const libraryPath = join(directory, 'libft.a');
  if (!await exists(libraryPath) || !(await lstat(libraryPath)).isFile())
    return result(exercise, start, false, 'output', 'libft.a oluşturulmadı.');
  const members = await runSandbox(directory, ['/usr/bin/ar', 't', '/input/libft.a']);
  if (members.code !== 0)
    return result(exercise, start, false, 'output', clean(members.stderr, directory) || 'libft.a geçerli bir statik kütüphane değil.');
  const expectedMembers = Object.keys(libftSources).map((name) => name.replace(/\.c$/u, '.o')).sort();
  const actualMembers = members.stdout.toString('utf8').split(/\r?\n/u).map((name) => name.trim()).filter(Boolean).sort();
  if (actualMembers.length !== expectedMembers.length || actualMembers.some((name, index) => name !== expectedMembers[index]))
    return result(exercise, start, false, 'output', `libft.a yalnızca beklenen beş object dosyasını içermeli. Alınan: ${actualMembers.join(', ') || 'boş'}`);
  const symbols = await runSandbox(directory, ['/usr/bin/nm', '-u', '/input/libft.a']);
  const unknown = symbols.stdout.toString('utf8').split(/\r?\n/u).map((line) => line.trim())
    .filter((line) => line && !line.endsWith(':'))
    .map((line) => line.split(/\s+/u).at(-1))
    .filter((name) => name && !['write', '_GLOBAL_OFFSET_TABLE_'].includes(name));
  if (symbols.code !== 0 || unknown.length)
    return result(exercise, start, false, 'rules', unknown.length ? `İzin verilmeyen çağrı: ${[...new Set(unknown)].join(', ')}` : 'Kütüphane sembolleri doğrulanamadı.');
  const harnessPath = join(directory, 'cwork_harness.c');
  const programPath = join(directory, 'program');
  await writeFile(harnessPath, libftHarness);
  try {
    const linked = await runSandbox(directory, ['/usr/bin/gcc', '-std=c17', '-Wall', '-Wextra', '-Werror', '/input/cwork_harness.c', '/input/libft.a', '-o', '/input/program'], { writable: true, seconds: 8, memory: 512 });
    if (linked.code !== 0)
      return result(exercise, start, false, 'link', clean(linked.stderr, directory) || 'libft.a test programına bağlanamadı.');
    const run = await execute(exercise, directory);
    if (run.error) return result(exercise, start, false, run.stage, run.error);
    const expected = Buffer.from('A|library 53');
    if (!run.stdout.equals(expected))
      return result(exercise, start, false, 'output', `Kütüphane fonksiyon çıktısı hatalı. Beklenen: ${JSON.stringify(expected.toString())}, alınan: ${JSON.stringify(run.stdout.toString('utf8').slice(0, 300))}`);
    return null;
  } finally {
    await Promise.all([rm(harnessPath, { force: true }), rm(programPath, { force: true })]);
  }
}

async function evaluateLibftScript(exercise, sources, directory, start) {
  for (const name of libftFiles) {
    const bytes = sources.get(name);
    if (!Buffer.isBuffer(bytes)) return result(exercise, start, false, 'validation', `${name} teslimde bulunamadı.`);
    if (bytes.includes(0)) return result(exercise, start, false, 'validation', `${name} dosyasında geçersiz ikili veri var.`);
    await writeFile(join(directory, name), bytes);
  }
  for (const name of Object.keys(libftSources)) {
    const checked = await runSandbox(directory, ['/bin/sh', '-c', `/usr/bin/gcc -std=c17 -Wall -Wextra -Werror -c /input/${name} -o /tmp/student.o && /usr/bin/nm -u /tmp/student.o`]);
    if (checked.code !== 0) return result(exercise, start, false, 'compile', clean(checked.stderr, directory) || `${name} uyarısız derlenemedi.`);
    const unknown = checked.stdout.toString('utf8').split(/\r?\n/u).map((line) => line.trim().split(/\s+/u).at(-1))
      .filter((symbol) => symbol && !['write', '_GLOBAL_OFFSET_TABLE_'].includes(symbol));
    if (unknown.length) return result(exercise, start, false, 'rules', `${name} içinde izin verilmeyen çağrı: ${[...new Set(unknown)].join(', ')}`);
  }
  const script = await runSandbox(directory, ['/bin/sh', '-c', 'cd /input && /bin/sh ./libft_creator.sh'], { writable: true, seconds: 12, memory: 512 });
  if (script.timedOut || [124, 137].includes(script.code)) return result(exercise, start, false, 'runtime', 'libft_creator.sh süre sınırını aştı.');
  if (script.outputLimited) return result(exercise, start, false, 'runtime', 'libft_creator.sh aşırı çıktı üretti.');
  if (script.code !== 0) return result(exercise, start, false, 'runtime', clean(script.stderr, directory) || `libft_creator.sh ${script.code} koduyla kapandı.`);
  for (const name of libftFiles) {
    if (!(await readFile(join(directory, name))).equals(sources.get(name)))
      return result(exercise, start, false, 'rules', `libft_creator.sh teslim dosyasını değiştirdi: ${name}`);
  }
  const entries = (await readdir(directory)).sort();
  const expectedEntries = [...libftFiles, 'libft.a'].sort();
  if (entries.length !== expectedEntries.length || entries.some((name, index) => name !== expectedEntries[index]))
    return result(exercise, start, false, 'rules', `Script yalnızca libft.a bırakmalı. Beklenmeyen çıktı: ${entries.filter((name) => !expectedEntries.includes(name)).join(', ') || 'eksik dosya'}`);
  const libraryFailure = await inspectLibft(exercise, directory, start);
  return libraryFailure ?? result(exercise, start, true, 'complete');
}

async function runMake(exercise, directory, start, targets = []) {
  const run = await runSandbox(directory, ['/usr/bin/make', '-C', '/input', '--no-print-directory', ...targets], { writable: true, seconds: 12, memory: 512 });
  if (run.timedOut || [124, 137].includes(run.code)) return { failure: result(exercise, start, false, 'runtime', `make ${targets.join(' ')} süre sınırını aştı.`) };
  if (run.outputLimited) return { failure: result(exercise, start, false, 'runtime', 'Makefile aşırı çıktı üretti.') };
  if (run.code !== 0) return { failure: result(exercise, start, false, 'runtime', clean(run.stderr, directory) || `make ${targets.join(' ')} başarısız oldu.`) };
  return { run };
}

async function evaluateMakefile(exercise, source, directory, start) {
  if (!Buffer.isBuffer(source) || source.includes(0)) return result(exercise, start, false, 'validation', 'Makefile eksik veya ikili veri içeriyor.');
  const sourceNames = Object.keys(libftSources);
  const objectNames = sourceNames.map((file) => file.replace(/\.c$/u, '.o'));
  const baseFiles = ['Makefile', 'includes/ft.h', 'srcs/do_not_compile.c', ...sourceNames.map((name) => `srcs/${name}`)];
  await writeFile(join(directory, 'Makefile'), source);
  await mkdir(join(directory, 'srcs'));
  await mkdir(join(directory, 'includes'));
  await writeFile(join(directory, 'includes', 'ft.h'), libftHeader);
  for (const [name, contents] of Object.entries(libftSources)) await writeFile(join(directory, 'srcs', name), contents);
  await writeFile(join(directory, 'srcs', 'do_not_compile.c'), 'void cwork_do_not_compile(void){}\n');

  const first = await runMake(exercise, directory, start);
  if (first.failure) return first.failure;
  const firstOutput = Buffer.concat([first.run.stdout, first.run.stderr]).toString('utf8');
  const commandLines = firstOutput.split(/\r?\n/u).filter((line) => /\bgcc\b/u.test(line));
  if (!commandLines.length || commandLines.some((line) => {
    const wall = line.indexOf('-Wall');
    const extra = line.indexOf('-Wextra');
    const error = line.indexOf('-Werror');
    return wall < 0 || extra < wall || error < extra;
  })) return result(exercise, start, false, 'rules', 'Derleme komutlarında gcc ile -Wall -Wextra -Werror seçenekleri bu sırada görünmeli.');
  if (sourceNames.some((name) => !commandLines.some((line) => line.includes(name))))
    return result(exercise, start, false, 'rules', 'Makefile her beklenen kaynağın gcc derleme komutunu göstermeli.');
  if (!firstOutput.split(/\r?\n/u).some((line) => /(?:^|\s)(?:\/usr\/bin\/)?ar(?:\s|$)/u.test(line)))
    return result(exercise, start, false, 'rules', 'Makefile kütüphane oluşturma komutunu da göstermeli.');
  if (commandLines.some((line) => line.includes('do_not_compile.c')))
    return result(exercise, start, false, 'rules', 'Makefile wildcard ile subject dışındaki kaynakları derliyor.');
  const changedAfterBuild = await verifyMakeInputs(exercise, directory, start, source);
  if (changedAfterBuild) return changedAfterBuild;
  const initialArchiveFailure = await inspectLibft(exercise, directory, start);
  if (initialArchiveFailure) return initialArchiveFailure;
  for (const name of objectNames) {
    if (!await exists(join(directory, 'srcs', name))) return result(exercise, start, false, 'output', `${name} srcs klasöründe oluşturulmadı.`);
  }
  if (await exists(join(directory, 'srcs', 'do_not_compile.o')))
    return result(exercise, start, false, 'rules', 'Makefile beklenmeyen kaynak dosyasını derledi.');

  const second = await runMake(exercise, directory, start);
  if (second.failure) return second.failure;
  if (/\b(?:gcc|cc|ar)\b/u.test(Buffer.concat([second.run.stdout, second.run.stderr]).toString('utf8')))
    return result(exercise, start, false, 'rules', 'Değişiklik yokken make gereksiz yeniden derleme yaptı.');

  const cleanRun = await runMake(exercise, directory, start, ['clean']);
  if (cleanRun.failure) return cleanRun.failure;
  if (!await exists(join(directory, 'libft.a'))) return result(exercise, start, false, 'output', 'clean kuralı libft.a dosyasını silmemeli.');
  for (const name of objectNames) {
    if (await exists(join(directory, 'srcs', name))) return result(exercise, start, false, 'output', `clean kuralı ${name} dosyasını silmedi.`);
  }
  const changedAfterClean = await verifyMakeInputs(exercise, directory, start, source);
  if (changedAfterClean) return changedAfterClean;
  const dirtyClean = await verifyExactFiles(exercise, directory, start, [...baseFiles, 'libft.a'], 'make clean');
  if (dirtyClean) return dirtyClean;

  const fcleanRun = await runMake(exercise, directory, start, ['fclean']);
  if (fcleanRun.failure) return fcleanRun.failure;
  if (await exists(join(directory, 'libft.a'))) return result(exercise, start, false, 'output', 'fclean kuralı libft.a dosyasını silmedi.');
  const changedAfterFclean = await verifyMakeInputs(exercise, directory, start, source);
  if (changedAfterFclean) return changedAfterFclean;
  const dirtyFclean = await verifyExactFiles(exercise, directory, start, baseFiles, 'make fclean');
  if (dirtyFclean) return dirtyFclean;
  const allRun = await runMake(exercise, directory, start, ['all']);
  if (allRun.failure) return allRun.failure;
  if (await inspectLibft(exercise, directory, start)) return result(exercise, start, false, 'output', 'all kuralı geçerli libft.a üretmedi.');
  const fcleanAgain = await runMake(exercise, directory, start, ['fclean']);
  if (fcleanAgain.failure) return fcleanAgain.failure;
  const namedRun = await runMake(exercise, directory, start, ['libft.a']);
  if (namedRun.failure) return namedRun.failure;
  if (await inspectLibft(exercise, directory, start)) return result(exercise, start, false, 'output', 'libft.a hedefi kütüphaneyi üretmedi.');
  const finalClean = await runMake(exercise, directory, start, ['fclean']);
  if (finalClean.failure) return finalClean.failure;
  const reRun = await runMake(exercise, directory, start, ['re']);
  if (reRun.failure) return reRun.failure;
  const finalArchiveFailure = await inspectLibft(exercise, directory, start);
  if (finalArchiveFailure) return finalArchiveFailure;
  const changedAfterTargets = await verifyMakeInputs(exercise, directory, start, source);
  if (changedAfterTargets) return changedAfterTargets;
  const cleanAfterRe = await runMake(exercise, directory, start, ['clean']);
  if (cleanAfterRe.failure) return cleanAfterRe.failure;
  const dirtyFinalClean = await verifyExactFiles(exercise, directory, start, [...baseFiles, 'libft.a'], 'make re ardından make clean');
  if (dirtyFinalClean) return dirtyFinalClean;
  return result(exercise, start, true, 'complete');
}

export async function evaluateCExercise(exercise, source, moduleDirectory) {
  const start = Date.now();
  const directory = join(moduleDirectory, exercise.id);
  await mkdir(directory, { recursive: true });
  if (exercise.kind === 'libft-script') {
    const sources = source instanceof Map ? source : new Map();
    return evaluateLibftScript(exercise, sources, directory, start);
  }
  if (exercise.kind === 'makefile') return evaluateMakefile(exercise, source, directory, start);
  if (!Buffer.isBuffer(source) || source.includes(0)) return result(exercise, start, false, 'validation', 'Kaynak dosyada gecersiz ikili veri var.');
  await writeFile(join(directory, exercise.file), source);
  for (const [name, contents] of Object.entries(exercise.supportFiles ?? {})) {
    await writeFile(join(directory, name), contents);
  }

  if (exercise.header) {
    const flags = ['-std=c17', '-Wall', '-Wextra', '-Werror', '-fno-stack-protector', '-I/input'];
    await writeFile(join(directory, 'cwork_harness.c'), exercise.harness);
    const linked = await runSandbox(directory, ['/usr/bin/gcc', ...flags, '/input/cwork_harness.c', '-o', '/input/program'], { writable: true, seconds: 8, memory: 512 });
    if (linked.code !== 0) return result(exercise, start, false, 'compile', clean(linked.stderr, directory) || 'Header test programi derlenemedi. Tanimlari ve makrolari kontrol et.');
    for (const [index, test] of exercise.cases.entries()) {
      const run = await execute(exercise, directory, test.args);
      if (run.error) return result(exercise, start, false, run.stage, `Test ${index + 1}: ${test.name}.\n${run.error}`);
      const expected = Buffer.from(test.expected);
      if (!run.stdout.equals(expected)) return result(exercise, start, false, 'output', `Test ${index + 1}: ${test.name}.\nBeklenen: ${JSON.stringify(test.expected)}\nAlinan: ${JSON.stringify(run.stdout.toString('utf8').slice(0, 300))}`);
    }
    return result(exercise, start, true, 'complete');
  }
  const compilation = await compileObject(exercise, directory);
  if (compilation.error) return result(exercise, start, false, 'compile', compilation.error);
  if (compilation.rules) return result(exercise, start, false, 'rules', compilation.rules);

  if (exercise.program) {
    const linked = await runSandbox(directory, ['/usr/bin/gcc', ...compilation.flags, '/input/student.o', '-o', '/input/program'], { writable: true, seconds: 8, memory: 512 });
    if (linked.code !== 0) return result(exercise, start, false, 'link', clean(linked.stderr, directory) || 'Program olusturulamadi.');
    for (const [index, test] of exercise.cases.entries()) {
      const run = await execute(exercise, directory, test.args);
      if (run.error) return result(exercise, start, false, run.stage, `Test ${index + 1}: ${test.name}.\n${run.error}`);
      const expected = Buffer.from(test.expected);
      if (!run.stdout.equals(expected)) return result(exercise, start, false, 'output', `Test ${index + 1}: ${test.name}.\nBeklenen: ${JSON.stringify(test.expected)}\nAlinan: ${JSON.stringify(run.stdout.toString('utf8').slice(0, 300))}`);
    }
    return result(exercise, start, true, 'complete');
  }

  await writeFile(join(directory, 'cwork_harness.c'), exercise.harness);
  const linked = await runSandbox(directory, ['/usr/bin/gcc', ...compilation.flags, '-I/input', '/input/student.o', '/input/cwork_harness.c', ...(exercise.linkFlags ?? []), '-o', '/input/program'], { writable: true, seconds: 8, memory: 512 });
  if (linked.code !== 0) return result(exercise, start, false, 'link', clean(linked.stderr, directory) || 'Test programi olusturulamadi. Fonksiyon prototipini kontrol et.');
  const run = await execute(exercise, directory);
  if (run.error) return result(exercise, start, false, run.stage, run.error);
  if (!run.stdout.equals(exercise.expected)) return result(exercise, start, false, 'output', `Beklenen: ${JSON.stringify(exercise.expected.toString('utf8'))}\nAlinan: ${JSON.stringify(run.stdout.toString('utf8').slice(0, 300))}`);
  return result(exercise, start, true, 'complete');
}
