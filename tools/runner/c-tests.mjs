import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runSandbox, windowsPathToWsl } from './sandbox.mjs';

const fn = (id, title, file, harness, allowed = [], expected = '') => ({ id, title, file, harness, allowed, expected: Buffer.from(expected) });
const program = (id, title, file, cases, allowed = ['write']) => ({ id, title, file, cases, allowed, program: true });
const fail = '#define FAIL(s) do { (void)write(2, s, sizeof(s) - 1); return (1); } while (0)\n';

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

export async function evaluateCExercise(exercise, source, moduleDirectory) {
  const start = Date.now();
  const directory = join(moduleDirectory, exercise.id);
  await mkdir(directory, { recursive: true });
  if (source.includes(0)) return result(exercise, start, false, 'validation', 'Kaynak dosyada gecersiz ikili veri var.');
  await writeFile(join(directory, exercise.file), source);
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
  const linked = await runSandbox(directory, ['/usr/bin/gcc', ...compilation.flags, '/input/student.o', '/input/cwork_harness.c', '-o', '/input/program'], { writable: true, seconds: 8, memory: 512 });
  if (linked.code !== 0) return result(exercise, start, false, 'link', clean(linked.stderr, directory) || 'Test programi olusturulamadi. Fonksiyon prototipini kontrol et.');
  const run = await execute(exercise, directory);
  if (run.error) return result(exercise, start, false, run.stage, run.error);
  if (!run.stdout.equals(exercise.expected)) return result(exercise, start, false, 'output', `Beklenen: ${JSON.stringify(exercise.expected.toString('utf8'))}\nAlinan: ${JSON.stringify(run.stdout.toString('utf8').slice(0, 300))}`);
  return result(exercise, start, true, 'complete');
}
