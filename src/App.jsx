import { useEffect, useRef } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/AuthContext'
import Layout from './components/Layout'
import PullToRefresh from './components/PullToRefresh'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Ogrenciler from './pages/Ogrenciler'
import Ogretmenler from './pages/Ogretmenler'
import Muhasebe from './pages/Muhasebe'
import Siniflar from './pages/Siniflar'
import SinifDetay from './pages/SinifDetay'
import DersProgrami from './pages/DersProgrami'
import GunlukProgram from './pages/GunlukProgram'
import Yoklama from './pages/Yoklama'
import GecmisYoklama from './pages/GecmisYoklama'
import YoklamaRaporu from './pages/YoklamaRaporu'
import Makbuz from './pages/Makbuz'
import MakbuzGunluk from './pages/MakbuzGunluk'
import BireBir from './pages/BireBir'
import Ekstre from './pages/Ekstre'
import OgretmenEkstre from './pages/OgretmenEkstre'
import OgretmenEkstreSecici from './pages/OgretmenEkstreSecici'
import GenelBireBirEkstre from './pages/GenelBireBirEkstre'
import TopluEkstre from './pages/TopluEkstre'
import GelirRaporu from './pages/GelirRaporu'
import AylikTahsilat from './pages/AylikTahsilat'
import Giderler from './pages/Giderler'
import Hatirlatmalar from './pages/Hatirlatmalar'
import AylikOzet from './pages/AylikOzet'
import BorcYaslandirma from './pages/BorcYaslandirma'
import KullaniciOlustur from './pages/KullaniciOlustur'
import Kantin from './pages/Kantin'
import KantinFiyatListesi from './pages/KantinFiyatListesi'
import KantinGunlukRapor from './pages/KantinGunlukRapor'
import SinavKitapciklari from './pages/SinavKitapciklari'
import SinavYukle from './pages/SinavYukle'
import SinavSonuclari from './pages/SinavSonuclari'
import HataKitapcigi from './pages/HataKitapcigi'
import DersBazliHataKitapcigi from './pages/DersBazliHataKitapcigi'
import Karnem from './pages/Karnem'
import Yoklamalarim from './pages/Yoklamalarim'
import Sozlesme from './pages/Sozlesme'
import SifreSifirla from './pages/SifreSifirla'
import GirisKayitlari from './pages/GirisKayitlari'
import SifremiDegistir from './pages/SifremiDegistir'
import Odev from './pages/Odev'
import KitapYukle from './pages/KitapYukle'
import OgrenciZamanCizelgesi from './pages/OgrenciZamanCizelgesi'
import YedekAl from './pages/YedekAl'
import ZilSistemi from './pages/ZilSistemi'
import Duyurular from './pages/Duyurular'
import UygulamaYuklemeleri from './pages/UygulamaYuklemeleri'

// zamanAsimiOldu true ise (AuthContext.jsx: 12 saniyede bir türlü yüklenmediyse)
// sonsuza kadar dönen "Yükleniyor..." yerine kullanıcının en azından tekrar
// deneyebileceği bir buton gösteriyoruz — önceden bu durumda çıkışsız kalınıyordu.
//
// OTOMATİK YENİLEME — kullanıcı isteği: "zil çalan bilgisayar"da (kimsenin
// başında oturmadığı, günlerce açık kalan bir cihazda) bu ekran çıktığında
// "Sayfayı Yenile" butonuna basacak kimse yok — sayfa orada takılı kalıyor,
// ta ki biri fark edip bilgisayarın başına geçene (ya da elle tarayıcı
// verilerini temizleyene) kadar. Aşağıdaki efekt, butona basılmasını
// BEKLEMEDEN birkaç saniye sonra kendiliğinden bir kez yeniler. Art arda
// (ör. Supabase projesinin kendisi o an gerçekten çökmüşse) sonsuz bir
// yenileme döngüsüne girmeyelim diye, son otomatik denemenin zamanı
// sessionStorage'a yazılıyor — aradan 2 dakikadan AZ geçtiyse bir daha
// otomatik denemiyor, sadece butonu gösteriyor (bir insan varsa yine de
// elle deneyebilsin diye).
const OTOMATIK_YENILEME_ANAHTARI = 'sa_son_oto_yenileme_denemesi'

function Yukleniyor({ zamanAsimiOldu }) {
  const denendiRef = useRef(false)

  useEffect(() => {
    if (!zamanAsimiOldu || denendiRef.current) return
    denendiRef.current = true
    let sonDeneme = 0
    try {
      sonDeneme = Number(sessionStorage.getItem(OTOMATIK_YENILEME_ANAHTARI)) || 0
    } catch {
      return // sessionStorage'a erişilemiyorsa (ör. gizli sekme) otomatik yenileme atlanır
    }
    if (Date.now() - sonDeneme < 2 * 60 * 1000) return // yakın zamanda zaten denendi, döngüye girme
    const id = setTimeout(() => {
      try {
        sessionStorage.setItem(OTOMATIK_YENILEME_ANAHTARI, String(Date.now()))
      } catch {
        return
      }
      window.location.reload()
    }, 4000)
    return () => clearTimeout(id)
  }, [zamanAsimiOldu])

  if (zamanAsimiOldu) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cream px-4">
        <div className="text-center">
          <p className="text-gray-500 mb-3">Bağlantı sorunu oluştu, sayfa yüklenemedi.</p>
          <p className="text-gray-400 text-sm mb-3">Sayfa birazdan kendiliğinden yeniden denenecek...</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-lacivert text-white px-4 py-2 rounded-lg font-semibold"
          >
            Sayfayı Yenile
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-cream">
      <p className="text-gray-400">Yükleniyor...</p>
    </div>
  )
}

function Korumali({ children, izinliRoller }) {
  const { session, profile, loading, zamanAsimiOldu } = useAuth()
  const location = useLocation()
  if (loading) return <Yukleniyor zamanAsimiOldu={zamanAsimiOldu} />
  if (!session) {
    const hedef = location.pathname + location.search
    // Sadece location.state'e güvenmek yetmiyor — Login.jsx giriş başarılı
    // olunca kendi içinde doğrudan "/" ana sayfaya yönlendirebiliyor, o zaman
    // state kaybolur. sessionStorage'a da yazıp Layout.jsx'te giriş sonrası
    // bu hedefe dönüyoruz, hangi yoldan "/" ye düşülürse düşülsün çalışsın diye.
    // "/" hedefini KAYDETMİYORUZ: giriş anında oturum bilgisi bir anlığına henüz
    // güncellenmemiş olabiliyor, o sırada "/" için de bu fonksiyon tetiklenip
    // asıl hedefi (ör. /gunluk) "/" ile ezip siliyordu — bug buradaydı.
    if (hedef && hedef !== '/giris' && hedef !== '/') {
      try { sessionStorage.setItem('sa_giris_sonrasi_hedef', hedef) } catch {}
    }
    return <Navigate to="/giris" state={{ from: hedef }} replace />
  }
  // Tam giriş yaptıktan hemen sonra bir sayfaya düşülürse "session" zaten
  // hazır ama "profile" (rol bilgisini içeren kayıt) veritabanından AYRI bir
  // istekle geliyor ve o istek henüz bitmemiş olabiliyor. ÖNCEDEN bu bekleme
  // sadece izinliRoller belirtilen sayfalarda yapılıyordu — izinliRoller
  // belirtilmeyen sayfalarda (ör. /program, ana sayfa) profile boşken hemen
  // çocuklar render ediliyordu. Bu sayfaların KENDİ içindeki "sayfa açılır
  // açılmaz veri çek" efektleri de genelde sadece BİR KEZ ([] bağımlılıkla)
  // çalıştığı için, o an profile boş olduğunda role özel veri (ör. öğretmenin
  // Bire Bir/Soru Çözümü seansları) hiç çekilmiyor, sayfa geç yenilenmedikçe
  // (başka bir işlem tekrar veri çekene kadar) hiç görünmüyordu — kullanıcının
  // "bazen geç geliyor" dediği asıl kök neden buydu. Artık profile,
  // izinliRoller olsun olmasın HER durumda beklenir; sayfa bileşenleri artık
  // her zaman dolu bir profile ile monte olur.
  if (!profile) return <Yukleniyor zamanAsimiOldu={zamanAsimiOldu} />
  if (izinliRoller && !izinliRoller.includes(profile?.rol)) return <Navigate to="/" replace />
  return children
}

function GirisSayfasi() {
  const { session, loading, zamanAsimiOldu } = useAuth()
  const location = useLocation()
  if (loading) return <Yukleniyor zamanAsimiOldu={zamanAsimiOldu} />
  if (session) return <Navigate to={location.state?.from || '/'} replace />
  return <Login />
}

// Kantin görevlisi giriş yapınca doğrudan Kantin sayfasına gitsin — Panel'de
// onunla ilgisi olmayan öğrenci/ödeme bilgileri var, o yüzden "/" onun için
// hiç gösterilmiyor.
// "zil" rolü de kantin gibi tek-amaçlı bir hesap — Panel'de onunla ilgisi
// olmayan bilgiler var, o yüzden doğrudan Zil Sistemi'ne yönlendiriliyor.
function AnaSayfa() {
  const { profile } = useAuth()
  if (profile?.rol === 'kantin') return <Navigate to="/kantin" replace />
  if (profile?.rol === 'zil') return <Navigate to="/zil-sistemi" replace />
  return <Dashboard />
}

function AnaUygulama() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/giris" element={<GirisSayfasi />} />

        {/* Yazdırılabilir sayfalar: kenar menüsüz, tam sayfa */}
        <Route
          path="/makbuz/:odemeId"
          element={
            <Korumali izinliRoller={['yonetici']}>
              <Makbuz />
            </Korumali>
          }
        />
        <Route
          path="/makbuz-gun/:ogrenciId/:tarih"
          element={
            <Korumali izinliRoller={['yonetici']}>
              <MakbuzGunluk />
            </Korumali>
          }
        />
        <Route
          path="/ekstre/:ogrenciId"
          element={
            <Korumali izinliRoller={['yonetici', 'veli']}>
              <Ekstre />
            </Korumali>
          }
        />
        <Route
          path="/ogretmen-ekstre/:ogretmenId"
          element={
            <Korumali izinliRoller={['yonetici', 'ogretmen']}>
              <OgretmenEkstre />
            </Korumali>
          }
        />
        <Route
          path="/bire-bir-genel-ekstre"
          element={
            <Korumali izinliRoller={['yonetici']}>
              <GenelBireBirEkstre />
            </Korumali>
          }
        />
        <Route
          path="/sozlesme/:sozlesmeId"
          element={
            <Korumali izinliRoller={['yonetici']}>
              <Sozlesme />
            </Korumali>
          }
        />
        <Route
          path="/hata-kitapcigi/:sonucId"
          element={
            <Korumali izinliRoller={['yonetici', 'veli', 'ogrenci', 'ogretmen']}>
              <HataKitapcigi />
            </Korumali>
          }
        />
        <Route
          path="/ders-hata-kitapcigi/:ogrenciId/:ders"
          element={
            <Korumali izinliRoller={['yonetici', 'veli', 'ogrenci', 'ogretmen']}>
              <DersBazliHataKitapcigi />
            </Korumali>
          }
        />
        <Route
          path="/kantin-fiyat-listesi"
          element={
            <Korumali izinliRoller={['yonetici']}>
              <KantinFiyatListesi />
            </Korumali>
          }
        />

        <Route
          path="/"
          element={
            <Korumali>
              <Layout />
            </Korumali>
          }
        >
          <Route index element={<AnaSayfa />} />
          <Route
            path="kantin"
            element={
              <Korumali izinliRoller={['yonetici', 'kantin']}>
                <Kantin />
              </Korumali>
            }
          />
          <Route
            path="kantin-gunluk-rapor"
            element={
              <Korumali izinliRoller={['yonetici', 'kantin']}>
                <KantinGunlukRapor />
              </Korumali>
            }
          />
          <Route
            path="ogrenciler"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Ogrenciler />
              </Korumali>
            }
          />
          <Route
            path="ogrenci/:ogrenciId"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <OgrenciZamanCizelgesi />
              </Korumali>
            }
          />
          <Route
            path="ogretmenler"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Ogretmenler />
              </Korumali>
            }
          />
          <Route
            path="kullanici-olustur"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <KullaniciOlustur />
              </Korumali>
            }
          />
          <Route
            path="sifre-sifirla"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <SifreSifirla />
              </Korumali>
            }
          />
          <Route
            path="giris-kayitlari"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <GirisKayitlari />
              </Korumali>
            }
          />
          <Route
            path="yedek-al"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <YedekAl />
              </Korumali>
            }
          />
          <Route
            path="duyurular"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Duyurular />
              </Korumali>
            }
          />
          <Route
            path="uygulama-yuklemeleri"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <UygulamaYuklemeleri />
              </Korumali>
            }
          />
          <Route
            path="zil-sistemi"
            element={
              <Korumali izinliRoller={['yonetici', 'zil']}>
                <ZilSistemi />
              </Korumali>
            }
          />
          <Route
            path="muhasebe"
            element={
              <Korumali izinliRoller={['yonetici', 'veli']}>
                <Muhasebe />
              </Korumali>
            }
          />
          <Route
            path="ogretmen-ekstresi"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <OgretmenEkstreSecici />
              </Korumali>
            }
          />
          <Route
            path="toplu-ekstre"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <TopluEkstre />
              </Korumali>
            }
          />
          <Route
            path="gelir-raporu"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <GelirRaporu />
              </Korumali>
            }
          />
          <Route
            path="aylik-tahsilat"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <AylikTahsilat />
              </Korumali>
            }
          />
          <Route
            path="giderler"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Giderler />
              </Korumali>
            }
          />
          <Route
            path="hatirlatmalar"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Hatirlatmalar />
              </Korumali>
            }
          />
          <Route
            path="aylik-ozet"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <AylikOzet />
              </Korumali>
            }
          />
          <Route
            path="borc-yaslandirma"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <BorcYaslandirma />
              </Korumali>
            }
          />
          <Route
            path="siniflar"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <Siniflar />
              </Korumali>
            }
          />
          <Route
            path="siniflar/:sinifId"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <SinifDetay />
              </Korumali>
            }
          />
          <Route path="program" element={<DersProgrami />} />
          <Route
            path="gunluk"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <GunlukProgram />
              </Korumali>
            }
          />
          <Route path="sifremi-degistir" element={<SifremiDegistir />} />
          <Route
            path="bire-bir"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen']}>
                <BireBir />
              </Korumali>
            }
          />
          <Route
            path="odev"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen', 'veli', 'ogrenci']}>
                <Odev />
              </Korumali>
            }
          />
          <Route
            path="kitap-yukle"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <KitapYukle />
              </Korumali>
            }
          />
          <Route
            path="yoklama"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen']}>
                <Yoklama />
              </Korumali>
            }
          />
          <Route
            path="gecmis-yoklama"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen']}>
                <GecmisYoklama />
              </Korumali>
            }
          />
          <Route
            path="yoklama-raporu"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen']}>
                <YoklamaRaporu />
              </Korumali>
            }
          />
          <Route
            path="sinav-kitapciklari"
            element={
              <Korumali izinliRoller={['yonetici', 'ogretmen']}>
                <SinavKitapciklari />
              </Korumali>
            }
          />
          <Route
            path="sinav-yukle"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <SinavYukle />
              </Korumali>
            }
          />
          <Route
            path="sinav-sonuclari"
            element={
              <Korumali izinliRoller={['yonetici']}>
                <SinavSonuclari />
              </Korumali>
            }
          />
          <Route
            path="karnem"
            element={
              <Korumali izinliRoller={['veli', 'ogrenci', 'yonetici', 'ogretmen']}>
                <Karnem />
              </Korumali>
            }
          />
          <Route
            path="yoklamalarim"
            element={
              <Korumali izinliRoller={['veli', 'ogrenci']}>
                <Yoklamalarim />
              </Korumali>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <PullToRefresh>
        <AnaUygulama />
      </PullToRefresh>
    </AuthProvider>
  )
}
