# CWork 53 — Özel WireGuard VDS kurulumu

Bu paket alan adı kullanmadan, yalnızca izin verilen WireGuard üyelerinin erişebildiği özel CWork 53 sunucusudur. Web portları genel internete açılmaz. Kullanıcı verileri, test/preview dosyaları, eski yedekler ve geliştirme önbellekleri pakete dahil değildir.

## 1. VDS seçimi

- Windows Server 2022 veya Windows Server 2025, tercihen Desktop Experience
- En az 4 vCPU, 8 GB RAM, 60 GB SSD
- **Nested virtualization** desteği (WSL2 test motoru için zorunlu)
- Sabit genel IPv4 adresi
- Yönetici yetkisine sahip parola korumalı Windows hesabı

Windows Server 2019 bu pakette desteklenmez. WireGuard çalışsa bile WSL2 tabanlı Bubblewrap kod değerlendiricisinin güvenilir kurulumu için Server 2022/2025 gerekir.

VDS siparişinden önce sağlayıcıya şu soruyu sorun: “Windows Server 2022/2025 VDS üzerinde nested virtualization, WSL2 ve Hyper-V sanallaştırma uzantıları kullanılabiliyor mu?”

## 2. Sağlayıcı güvenlik duvarı

VDS firmasının panelinde:

- UDP `51820`: açık (WireGuard)
- TCP `3389`: yalnızca kendi ev/ofis genel IP adresinizden açık olması önerilir (Uzak Masaüstü)
- TCP `80`, `443`, `3000`, `43142`: kapalı

Kurulumda farklı WireGuard portu seçerseniz 51820 yerine o UDP portunu açın. Site, VPN içinde `http://10.53.0.1` adresinde çalışır. HTTP yazmasına rağmen bağlantı WireGuard tüneli içinde uçtan uca şifrelenir ve genel internetten bu adrese erişilemez.

## 3. Paketi VDS'ye aktarma

İki yöntemden birini kullanın.

### Önerilen: private GitHub deposu

Paketi bilgisayarınızda açın ve içeriğini private GitHub reposuna gönderin. `.gitignore` dosyasını değiştirmeyin; `.vds`, veritabanı, teslim arşivleri, parolalar ve yedekler GitHub'a gönderilmez.

İlk kurulumu ZIP üzerinden tamamladıktan sonra gerekirse `deploy\windows-vds\github-connect.ps1` betiğini yönetici PowerShell penceresinden çalıştırın. Private reponun `git@github.com:KULLANICI/REPO.git` SSH adresini girin. Betiğin gösterdiği public anahtarı GitHub'da repo `Settings > Deploy keys > Add deploy key` bölümüne ekleyin ve **Allow write access** seçeneğini işaretlemeyin. ENTER'a bastığınızda mevcut klasör dosyalar silinmeden GitHub ana dalına bağlanır. Bundan sonra ana yönetim menüsündeki güncelleme seçeneği kullanılabilir.

### Alternatif: ZIP yükleme

ZIP'i VDS'ye yükleyip `C:\CWork53` altına çıkarın. `Kurulum.ps1` dosyasının bulunduğu klasörü kullanın. Bu yöntem siteyi çalıştırır ancak klasör Git deposu olmadığı için yönetim menüsündeki güncelleme seçeneği kullanılamaz; yeni sürümü tekrar dosya olarak aktarmanız gerekir.

## 4. İlk kurulum

PowerShell'i **Yönetici olarak** açın:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
cd C:\CWork53
.\Kurulum.ps1 -PublicIp VDS_GENEL_IP_ADRESI
```

Örnek:

```powershell
.\Kurulum.ps1 -PublicIp 203.0.113.25
```

Kurulum Windows sürümü ve WSL2'yi denetler; Node.js, Git, Caddy, WireGuard, Ubuntu, Bubblewrap ve derleyicileri kurar; özel `10.53.0.0/24` VPN ağını oluşturur; üretim derlemesini ve veritabanını hazırlar; yalnızca VPN içinden web erişimine izin verir.

WSL özellikleri ilk kez etkinleştiriliyorsa kurulum `3010` koduyla yeniden başlatma ister. VDS'yi yeniden başlatıp aynı komutu tekrar çalıştırın.

CWork 53 otomatik başlatma görevi parola istemez. Güvenli test motorundaki Ubuntu dağıtımı bu Windows kullanıcısına bağlı olduğu için görev, aynı yönetici VDS'de oturum açtığında otomatik çalışır. RDP penceresini yalnızca kapatmak veya bağlantıyı kesmek siteyi durdurmaz; **Oturumu kapat** işlemi site işlemlerini sonlandırabilir. Sunucu yeniden başladıktan sonra yönetici hesabıyla bir kez oturum açın. Görev istemiyorsanız ilk kurulum komutuna `-SkipStartupTask` ekleyebilirsiniz.

## 5. Kendinize ve arkadaşlarınıza VPN erişimi verme

VDS'de `CWork-Yonetim.cmd` dosyasını açıp **VPN kullanıcısı ekle** seçeneğini kullanın. Kendiniz dahil her kişi için ayrı kullanıcı adı girin. Her çalıştırmada `.vds\vpn-clients\KULLANICI.conf` dosyası oluşur. Her kişiye yalnızca kendi dosyasını güvenli biçimde gönderin; aynı dosyayı iki kişiye vermeyin.

Arkadaşın kendi bilgisayarında:

1. Resmî WireGuard uygulamasını kurar.
2. `Import tunnel(s) from file` ile kendisine verdiğiniz `.conf` dosyasını içe aktarır.
3. Tüneli `Activate` eder.
4. Tarayıcıda `http://10.53.0.1` adresini açar.
5. Site hesabını oluşturur veya giriş yapar.

VPN dosyası özel anahtar içerir. Dosya kaybolursa `CWork-Yonetim.cmd` içindeki **VPN kullanıcısı sil** seçeneğiyle erişimi iptal edin ve gerekiyorsa yeni kullanıcı dosyası oluşturun.

## 6. İlk site yöneticisi

Kurulum sonunda ilk yönetici anahtarı gösterilir ve `.vds\setup-token.txt` içinde korunur. Önce kendi WireGuard bağlantınızı oluşturup etkinleştirin, `http://10.53.0.1` adresine gidin ve ilk hesabı bu anahtarla oluşturun. Anahtarı arkadaşlarınıza göndermeyin.

## 7. GitHub'dan güncelleme

Kod üzerinde kendi bilgisayarınızda çalışın ve değişiklikleri private GitHub reposunun `main` dalına pushlayın. VDS kaynaklarında doğrudan değişiklik yapmayın.

`CWork-Yonetim.cmd` içindeki **GitHubdan güncelle** seçeneği; yerel değişiklikleri denetler, GitHub güncellemesinin ileri-sarma olduğunu doğrular, verileri yedekler, kodu çeker, bağımlılıkları/derlemeyi hazırlar ve başarılıysa servisleri yeni sürümle yeniden açar. VDS deploy key'ine yazma yetkisi vermeyin.

## 8. Yönetim dosyaları

- `CWork-Yonetim.cmd`: Durumu gösteren ana yönetim ekranıdır. Başlatma, durdurma, yeniden başlatma, GitHub güncellemesi, yedekleme, VPN kullanıcı yönetimi ve loglara erişim bu tek menüden yapılır.
- `Kurulum.ps1`: Yalnızca ilk kurulum veya kurulum onarımı için kullanılır.
- Gelişmiş PowerShell yardımcıları `deploy\windows-vds` klasöründe tutulur; normal kullanımda doğrudan açılmaları gerekmez.

Günlükler `.vds\logs`, yedekler `backups` klasöründedir. Yedekler WireGuard özel anahtarını içerdiğinden gizli tutulmalıdır.

## 9. Güvenlik kuralları

- Genel internete TCP 80, 443, 3000 veya 43142 açmayın.
- Sadece WireGuard UDP portu ve kısıtlı RDP erişimi açık olsun.
- Her kişiye ayrı WireGuard anahtarı verin.
- GitHub deposu private, VDS deploy key'i read-only olsun.
- `.vds`, `.wrangler`, `.local-data`, `backups`, `.env` ve `node_modules` GitHub'a yüklenmesin.
- Windows Update ve `CWork-Yonetim.cmd` içindeki yedekleme düzenli çalıştırılsın.
