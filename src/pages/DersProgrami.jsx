import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, tumSatirlariGetir } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { ilkHarfleriBuyukYap } from '../lib/adSoyadFormat'
import { useTaslakModu } from '../lib/taslakModu'
import { saatGoster } from '../lib/saatFormat'
import MusaitlikTablosu from '../components/MusaitlikTablosu'
import YoklamaKonuModal from '../components/YoklamaKonuModal'
import GunlukProgramListesi from '../components/GunlukProgramListesi'
import HaftalikProgramGoruntule from '../components/HaftalikProgramGoruntule'
import SinifBazliProgramTablosu from '../components/SinifBazliProgramTablosu'

const GUNLER = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
const GUNLER_KISA = ['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']
const DERS_ONERILERI = [
  'Matematik', 'Geometri', 'Türkçe/Edebiyat', 'Fizik', 'Kimya', 'Biyoloji', 'Tarih', 'Coğrafya',
  'Felsefe', 'İngilizce', 'Din Kültürü ve Ahlak Bilgisi', 'Beden Eğitimi', 'Fen Bilimleri', 'Sosyal Bilgiler',
]

// "Bu bir sınav" işaretlenince seçilebilecek sınav türleri — Yoklama
// Raporu'ndaki ayrı "Sınav Katılımı" özetinde bu etiketlerle gruplanır.
const SINAV_TURLERI = [
  { value: 'tyt_deneme', label: 'TYT Deneme Sınavı' },
  { value: 'ayt_deneme', label: 'AYT Deneme Sınavı' },
  { value: 'konu_analiz', label: 'Konu Analiz Sınavı' },
  { value: 'diger', label: 'Diğer Sınav' },
]
const SINAV_TURU_ETIKET = Object.fromEntries(SINAV_TURLERI.map((s) => [s.value, s.label]))

function saatKisalt(s) {
  return s ? s.slice(0, 5) : s
}

// Bugünün tarihini "YYYY-MM-DD" olarak YEREL saate göre üretir (toISOString
// KULLANMIYORUZ — Türkiye UTC+3 gece yarısına yakın saatlerde bir gün geriye
// kayabiliyor). Aynı desen BireBirDersDokumu.jsx'te de kullanılıyor.
function yerelBugunTarihi() {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// "YYYY-MM-DD" bir tarihe gün ekler/çıkarır (negatif de olabilir) — ders_programi
// sorgusundaki eski-pasif-satır kesme tarihini hesaplamak için (bkz. veriyiYenile).
function gunEkle(tarihStr, gunSayisi) {
  const t = new Date(tarihStr + 'T12:00:00')
  t.setDate(t.getDate() + gunSayisi)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

// ÖNEMLİ HATA DÜZELTMESİ (2026-09-20): "7 gün içindeki pasif satırlar" filtresi
// tabloyu 1000 satırın ALTINDA tutmak için eklenmişti (bkz. veriyiYenile'deki
// yorum), ama bu KIRILGAN bir çözümdü — aynı gün içinde birden fazla program
// güncellemesi (taslak yayınlama) yapılınca, o güne ait pasif satır sayısı tek
// başına 1000'i geçebiliyor (her yayınlama ~170 yeni pasif satır bırakıyor).
// Bu durumda Supabase/PostgREST sorguyu YİNE SESSİZCE 1000 satırda kesiyor —
// sıralama "gun" sonra "baslangic_saat" olduğu için, kesilen kısım hep en
// yüksek gün (Cumartesi/Pazar) ve o günün geç saatleri oluyor. Kullanıcı bunu
// "Pazar günü programı sanki silinmiş" ya da "Cumartesi 12.40 dersi kaybolmuş"
// olarak görüyor — VERİ SİLİNMİYOR, sorgu sadece hepsini getirmiyor.
//
// Kalıcı çözüm: kaç satır olursa olsun HEPSİNİ sayfalayarak (range ile döngü)
// çekmek — artık 1000 sınırının altında kalmaya güvenmiyoruz, ne kadar satır
// birikirse birikisin tam veri geliyor.
//
// ACİL GERİ ALMA (30 Eylül 2026): bir önceki değişiklikte "7 gün içinde
// pasif olanlar" filtresini TAMAMEN kaldırmıştım (geçmiş tarihlerde sınıf
// dersi görünmesin diye) — ama bu, bu sorguyu HER SAYFA AÇILIŞINDA (öğrenci/
// veli DAHİL, çünkü bu satır isYonetici şartına bağlı değil) filtresiz,
// TÜM ders_programi tablosunu (aktif+pasif, binlerce satır) çekmeye
// zorladı. Supabase kayıtlarında bunun öğrenci/veli gibi rollerde zaman
// aşımına (statement timeout) uğrayıp "Görüntülenecek ders programı
// bulunamadı" hatasına yol açtığı doğrulandı — yani geçmiş-tarih düzeltmesi
// YENİ, DAHA GENİŞ bir kesintiye sebep oldu. Bu yüzden filtre ACİL olarak
// GERİ KONULDU (eski, sorunsuz çalışan haline).
//
// ASIL ÇÖZÜM (2026-11, nihayet yapıldı — kullanıcı: "ders programında
// geçmişe gittikçe sınıf derslerinin bazıları kayboluyor, bunu düzelttik en
// az altı yedi defa yine aynı sıkıntı var"): yukarıdaki acil geri almanın
// kendi yorumu zaten doğru çözümü tarif ediyordu ("sadece yönetici bu
// sorguyu tam/filtresiz çeksin, öğrenci/veli/öğretmen için filtre kalsın")
// ama bu hiç uygulanmamıştı — filtre YA tamamen vardı (geçmiş kayboluyor)
// YA tamamen yoktu (zaman aşımı riski), ikisi arasında gidip gelinmiş,
// gerçek rol-bazlı çözüm hep "ayrı bir adıma" ertelenmiş. Şimdi tam olarak
// o çözüm: `tamGecmis` true'yken (sadece yönetici, bkz. çağıran
// veriyiYenile) 7-gün kesme filtresi HİÇ uygulanmıyor — Günlük Müsaitlik
// tablosunun ihtiyacı olan "ne kadar geçmişe gidilirse gidilsin o tarihte
// gerçekten var olan ders" bilgisi için TÜM aktif+pasif satırlar geliyor.
// Diğer roller (öğretmen/veli/öğrenci) zaten bu kadar geriye gitme ihtiyacı
// olmayan, zaman aşımına karşı daha hassas sorgularda olduğu için onlarda
// eski (güvenli) 7-günlük filtre AYNEN kalıyor.
async function tumDersProgramiSatirlariniGetir(tamGecmis) {
  const SAYFA_BOYU = 1000
  let hepsi = []
  let bas = 0
  while (true) {
    let sorgu = supabase
      .from('ders_programi')
      .select('*, siniflar(ad), profiles:ogretmen_profile_id(ad_soyad, brans)')
    if (!tamGecmis) {
      sorgu = sorgu.or(`aktif.eq.true,pasif_tarihi.gte.${gunEkle(yerelBugunTarihi(), -7)}`)
    }
    const { data, error } = await sorgu
      .order('gun')
      .order('baslangic_saat')
      .order('id')
      .range(bas, bas + SAYFA_BOYU - 1)
    if (error) return { data: hepsi.length ? hepsi : null, error }
    hepsi = hepsi.concat(data || [])
    if (!data || data.length < SAYFA_BOYU) break
    bas += SAYFA_BOYU
  }
  return { data: hepsi, error: null }
}

// Bir ISO zaman damgasını (ör. ders_programi.created_at) "YYYY-MM-DD" YEREL
// tarihine çevirir — yerelBugunTarihi() ile aynı desen, ama "şu an" yerine
// verilen bir zaman damgası için. musaitlikIcinProgram'ın "bu ders o tarihte
// zaten var mıydı" kontrolünde kullanılıyor.
function tarihStrYerel(isoStr) {
  if (!isoStr) return null
  const d = new Date(isoStr)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ÖNEMLİ DÜZELTME (11-TM / Edebiyat-Türkçe vakası — kullanıcı bildirimi:
// "geçmiş bütün haftalarda 7 Edebiyat 1 Türkçe görünüyor ama ben 4-4
// yapmıştım"): "baslangic_tarihi" alanı serbest/elle girilebilen bir alan —
// bazen bir satır, kendi OLUŞTURULMA tarihinden (created_at) GÜNLER/HAFTALAR
// ÖNCESİNE ait bir "başlangıç tarihi" ile kaydedilmiş oluyor (muhtemelen
// formda bir önceki düzenlemeden kalan değer temizlenmeden kaydedilmiş, ya da
// elle yanlış girilmiş). Böyle bir satırı "esas tarih" olarak olduğu gibi
// kabul edersek, BUGÜN yapılan bir düzenleme, "baslangic_tarihi" geçmişte bir
// tarihi gösteriyorsa, GEÇMİŞTEKİ her şeyi de sessizce değiştirmiş gibi
// görünüyor — oysa o satır o GEÇMİŞ tarihlerde VERİTABANINDA HENÜZ YOKTU.
// "baslangic_tarihi" SADECE kendi created_at'inden SONRAKİ (gerçekten ileri
// tarihli/planlı) bir değişiklik için güvenilir; created_at'ten önceki/eşit
// bir tarih içeriyorsa bunun yerine created_at'in tarihini kullanıyoruz
// (normal/varsayılan davranışla aynı: "eklendiği andan itibaren geçerli").
function esasTarihHesapla(d) {
  const olusturmaTarihi = tarihStrYerel(d.created_at)
  if (d.baslangic_tarihi && olusturmaTarihi && d.baslangic_tarihi > olusturmaTarihi) {
    return d.baslangic_tarihi
  }
  return d.baslangic_tarihi && !olusturmaTarihi ? d.baslangic_tarihi : olusturmaTarihi
}

// Haftalık ders programı belirli bir TARİHE değil, haftanın GÜNÜNE (1-7) bağlı
// bir şablon — bir derse tıklanınca yoklama/konu popup'ının hangi TARİH için
// açılacağını bilmemiz gerekiyor. En doğal varsayım: o gün BUGÜNSE bugün,
// değilse geriye doğru en yakın (bugün dahil, en fazla 6 gün önceki) aynı gün
// — yani "bu dersin en son işlendiği gün" (öğretmen isterse popup içindeki
// tarih kutusundan değiştirebilir).
function enYakinGunTarihi(gun) {
  const n = new Date()
  const bugunGunNo = ((n.getDay() + 6) % 7) + 1
  let fark = bugunGunNo - gun
  if (fark < 0) fark += 7
  const hedef = new Date(n.getFullYear(), n.getMonth(), n.getDate() - fark)
  return `${hedef.getFullYear()}-${String(hedef.getMonth() + 1).padStart(2, '0')}-${String(hedef.getDate()).padStart(2, '0')}`
}

// "Alındı" rozetinin hangi TARİHE ait olduğunu belirlemek için kullanılıyor.
// ÖNCEDEN burada "sonrakiGunTarihi" vardı — SADECE ileriye bakan (bugünse
// bugün, geçtiyse HER ZAMAN gelecek haftanın aynı günü) bir hesaptı. Bu,
// haftanın İÇİNDE ama bugünden ÖNCE kalmış bir günün (ör. bugün Salıysa, bu
// haftanın Pazartesi'si) yoklaması alınmış olsa bile rozetin hiç
// görünmemesine yol açıyordu — çünkü kontrol edilen tarih bu haftanın değil,
// GELECEK haftanın Pazartesi'siydi (kullanıcının bildirdiği hata: "bugün salı,
// programda pazartesiye bakıyorsa ve yoklama alınmışsa yine alındı görünsün").
// Artık HER ZAMAN BU HAFTANIN (Pazartesi'sinden başlayan) kendi tarihini
// döndürüyoruz — geçmiş ya da gelecek fark etmez, o hafta içindeki GERÇEK
// takvim tarihi. Aşağıdaki yoklama sorgusu da zaten bu haftanın Pazartesi'sinden
// itibaren çekiliyor (bkz. veriyiYenile içindeki "pazartesi" parametresi), o
// yüzden bu değişiklik farklı bir haftanın yoklamasının yanlışlıkla
// karışmasına yol açmaz — sadece AYNI haftanın doğru gününü hedefler.
function buHaftaGunTarihi(gun) {
  const { pazartesi } = haftaninPazartesiVePazari()
  const [yil, ay, gunSayi] = pazartesi.split('-').map(Number)
  const hedef = new Date(yil, ay - 1, gunSayi + (gun - 1))
  return `${hedef.getFullYear()}-${String(hedef.getMonth() + 1).padStart(2, '0')}-${String(hedef.getDate()).padStart(2, '0')}`
}

function araliklarCakisiyorMu(b1, s1, b2, s2) {
  return saatKisalt(b1) < saatKisalt(s2) && saatKisalt(b2) < saatKisalt(s1)
}


// "HH:MM" formatındaki bir saate dakika ekler — başlangıç saati girilince/
// doldurulunca bitiş saatini otomatik +45 dakika önermek için kullanılır.
function saateDakikaEkle(saat, dakika) {
  if (!saat) return ''
  const [h, m] = saat.split(':').map(Number)
  const toplamDakika = (((h * 60 + m + dakika) % (24 * 60)) + 24 * 60) % (24 * 60)
  const yeniSaat = Math.floor(toplamDakika / 60)
  const yeniDakika = toplamDakika % 60
  return `${String(yeniSaat).padStart(2, '0')}:${String(yeniDakika).padStart(2, '0')}`
}

// Yeni eklenmek istenen ders saatinin, mevcut programla (aynı sınıf ya da aynı
// öğretmen üzerinden — öğretmen artık ders_programi satırından okunuyor) çakışıp
// çakışmadığını kontrol eder.
// hedefSinifId: "Birleşik ders" özelliğinde, formun ana sınıfı DIŞINDA
// birleştirilen her bir sınıfı da AYRI AYRI kontrol edebilmek için — verilmezse
// varsayılan olarak formun kendi sinifId'sini kullanır, davranış değişmez.
function cakismaBul({ sinifId, gun, baslangic, bitis, ogretmenId, hedefSinifId = sinifId }, program, haricId = null) {
  if (!hedefSinifId || !baslangic || !bitis) return null

  for (const p of program) {
    if (p.id === haricId) continue
    if (p.gun !== gun) continue
    const ayniSinif = p.sinif_id === hedefSinifId
    const ayniOgretmen = !!ogretmenId && p.ogretmen_profile_id === ogretmenId
    if (!ayniSinif && !ayniOgretmen) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, p.baslangic_saat, p.bitis_saat)) continue

    return {
      tur: ayniSinif ? 'sinif' : 'ogretmen',
      sinifAdi: p.sinif_adi,
      dersAdi: p.ders_adi,
      saat: `${saatGoster(p.baslangic_saat)}–${saatGoster(p.bitis_saat)}`,
      gun: GUNLER[p.gun],
    }
  }
  return null
}

// GÜVENLİK AĞI: bir "Tümünü/Planı/Günü Yayınla" işlemi bittikten SONRA,
// veritabanından TAZE veri çekip okul genelinde hâlâ aktif+çakışan ders kalıp
// kalmadığını kontrol eder. "28 Eylül Yeni Program" vakasında yaşandığı gibi
// (bazı eski dersler elle/uygulama-dışı yollarla eklenmiş "kaldırma"
// taslaklarının yayın sırasında tam uygulanmaması yüzünden aktif kalmıştı),
// yayın ekranda "başarılı" görünse bile arka planda bir kaldırma sessizce
// tutmayabilir — bu artık günlerce fark edilmeden kalmasın diye, her toplu
// yayından sonra otomatik çalışır. ders_programi ekrandaki `program` state'i
// henüz yenilenmediği için değil, doğrudan veritabanından okunur.
async function yayinSonrasiCakismaBul(siniflar, ogretmenler) {
  const { data, error } = await tumSatirlariGetir(() =>
    supabase
      .from('ders_programi')
      .select('id, ders_adi, gun, sinif_id, ogretmen_profile_id, baslangic_saat, bitis_saat')
      .eq('aktif', true)
  )
  if (error || !data) return []

  const sinifAdi = (id) => siniflar.find((s) => s.id === id)?.ad || 'Bilinmeyen sınıf'
  const ogretmenAdi = (id) => ogretmenler.find((o) => o.id === id)?.ad_soyad || 'öğretmensiz'

  const bulunanlar = []
  for (let i = 0; i < data.length; i++) {
    for (let j = i + 1; j < data.length; j++) {
      const a = data[i]
      const b = data[j]
      if (a.gun !== b.gun) continue
      const ayniSinif = a.sinif_id === b.sinif_id
      const ayniOgretmen = !!a.ogretmen_profile_id && a.ogretmen_profile_id === b.ogretmen_profile_id
      if (!ayniSinif && !ayniOgretmen) continue
      if (!araliklarCakisiyorMu(a.baslangic_saat, a.bitis_saat, b.baslangic_saat, b.bitis_saat)) continue
      bulunanlar.push(
        `${GUNLER[a.gun]} ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} — ${sinifAdi(a.sinif_id)}: "${a.ders_adi || '?'}" (${ogretmenAdi(a.ogretmen_profile_id)}) ile "${b.ders_adi || '?'}" (${ogretmenAdi(b.ogretmen_profile_id)}, ${sinifAdi(b.sinif_id)}) çakışıyor`
      )
    }
  }
  return bulunanlar
}

// Bir sınıf dersi taslağını yayınlarken, aynı öğretmenin o gün/saatte zaten bir
// BİRE BİR dersi (haftalık atama YA DA tek seferlik/tekil kayıt) olup olmadığını
// kontrol eder. Eskiden cakismaBul() SADECE ders_programi'ni (diğer sınıf
// derslerini) kontrol ediyordu — bire bir dersler hiç bakılmadığı için, bir
// öğretmenin bire bir dersi olan saate sınıf dersi taslağı sessizce yayınlanıp
// üstüne biniyordu (bkz. Gülem Nur Kaynar / Elif Lina Ercan Cumartesi 11.45
// vakası). Tekil (tarih bağlı) kayıtlar için haftanın günü, o kaydın tarihinden
// hesaplanır (gunNumaraTarihten) — sadece BUGÜN ve sonrası tekil kayıtlar
// kontrol edilir, geçmiş tarihli olanlar zaten olup bitmiş sayılır.
function bireBirCakismaBul(gun, baslangic, bitis, ogretmenId, atamalar = [], yoklamalar = [], ogrenciAdMap = new Map()) {
  if (!ogretmenId || !baslangic || !bitis) return null
  const bugun = yerelBugunTarihi()

  for (const a of atamalar) {
    if (!a.aktif || a.gun !== gun) continue
    if (a.ogretmen_profile_id !== ogretmenId) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, a.baslangic_saat, a.bitis_saat)) continue
    const ogrAdi = a.ogrenciler?.ad_soyad || ogrenciAdMap.get(a.ogrenci_id) || 'bir öğrenci'
    return {
      saat: `${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)}`,
      gun: GUNLER[gun],
      aciklama: `bu öğretmenin ${GUNLER[gun]} günü ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} arası "${ogrAdi}" ile haftalık bire bir dersi var`,
    }
  }

  for (const y of yoklamalar) {
    if (!y.tarih || y.tarih < bugun) continue
    if (y.durum === 'gelmedi') continue
    if (y.ogretmen_profile_id !== ogretmenId) continue
    if (gunNumaraTarihten(y.tarih) !== gun) continue
    if (!y.baslangic_saat || !y.bitis_saat) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, y.baslangic_saat, y.bitis_saat)) continue
    const ogrAdi = ogrenciAdMap.get(y.ogrenci_id) || 'bir öğrenci'
    return {
      saat: `${saatGoster(y.baslangic_saat)}–${saatGoster(y.bitis_saat)}`,
      gun: GUNLER[gun],
      aciklama: `bu öğretmenin ${y.tarih} tarihinde (${GUNLER[gun]}) ${saatGoster(y.baslangic_saat)}–${saatGoster(y.bitis_saat)} arası "${ogrAdi}" ile bire bir dersi var`,
    }
  }

  return null
}

// Ders Programı sayfasından bire-bir HAFTALIK bir taslağı yayınlarken (aynı
// planın bire-bir taslaklarını da artık buradan tek yerden yayınlayabilme
// isteğiyle eklendi — bkz. BireBir.jsx'teki cakismaBul, aynı mantık burada
// tekrarlanıyor çünkü iki sayfa ayrı state/veri şekilleriyle çalışıyor).
// Sınıf programını, DİĞER haftalık bire bir atamalarını (öğretmen tarafı) ve
// aynı öğrencinin başka bir öğretmenle olan haftalık dersini kontrol eder.
function bireBirHaftalikCakismaBul({ ogrenciId, ogretmenId, gun, baslangic, bitis, haricAtamaId }, program, atamalar, ogrenciAdMap, ogretmenler) {
  if (!ogretmenId || !baslangic || !bitis) return null

  for (const p of program) {
    if (p.gun !== gun || p.ogretmen_profile_id !== ogretmenId) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, p.baslangic_saat, p.bitis_saat)) continue
    return {
      aciklama: `bu öğretmenin ${GUNLER[p.gun]} günü ${saatGoster(p.baslangic_saat)}–${saatGoster(p.bitis_saat)} arası "${p.ders_adi || p.sinif_adi}" sınıf dersi var`,
    }
  }

  for (const a of atamalar) {
    if (a.id === haricAtamaId) continue
    if (!a.aktif || a.gun !== gun) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, a.baslangic_saat, a.bitis_saat)) continue
    if (a.ogretmen_profile_id === ogretmenId) {
      const ogrAdi = a.ogrenciler?.ad_soyad || ogrenciAdMap.get(a.ogrenci_id) || 'bir öğrenci'
      return {
        aciklama: `bu öğretmenin ${GUNLER[a.gun]} günü ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} arası "${ogrAdi}" ile bire bir dersi var`,
      }
    }
    if (ogrenciId && a.ogrenci_id === ogrenciId) {
      const ogrtAdi = (ogretmenler || []).find((o) => o.id === a.ogretmen_profile_id)?.ad_soyad || 'başka bir öğretmen'
      return {
        aciklama: `bu öğrencinin her hafta ${GUNLER[a.gun]} günü ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} arası "${ogrtAdi}" ile başka bir bire bir dersi var`,
      }
    }
  }

  return null
}

// Ders Programı sayfasından bire-bir TEKİL (tarihe bağlı) ya da soru çözümü
// taslağını yayınlarken aynı kontrolü yapar — sınıf programı, haftalık bire
// bir atamaları (o tarihin haftanın günü üzerinden) ve AYNI TARİHTEKİ başka
// tekil kayıtlar (BireBir.jsx'teki tekSeferlikCakismaBul ile aynı mantık).
function bireBirTekilCakismaBul({ ogrenciId, ogretmenId, tarih, baslangic, bitis }, program, atamalar, yoklamalar, ogrenciAdMap, ogretmenler) {
  if (!ogretmenId || !tarih || !baslangic || !bitis) return null
  const gun = gunNumaraTarihten(tarih)

  for (const p of program) {
    if (p.gun !== gun || p.ogretmen_profile_id !== ogretmenId) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, p.baslangic_saat, p.bitis_saat)) continue
    return {
      aciklama: `bu öğretmenin ${GUNLER[p.gun]} günü ${saatGoster(p.baslangic_saat)}–${saatGoster(p.bitis_saat)} arası "${p.ders_adi || p.sinif_adi}" sınıf dersi var`,
    }
  }

  for (const a of atamalar) {
    if (!a.aktif || a.gun !== gun) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, a.baslangic_saat, a.bitis_saat)) continue
    if (a.ogretmen_profile_id === ogretmenId) {
      const ogrAdi = a.ogrenciler?.ad_soyad || ogrenciAdMap.get(a.ogrenci_id) || 'bir öğrenci'
      return {
        aciklama: `bu öğretmenin ${GUNLER[a.gun]} günü ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} arası "${ogrAdi}" ile haftalık bire bir dersi var`,
      }
    }
    if (ogrenciId && a.ogrenci_id === ogrenciId) {
      const ogrtAdi = (ogretmenler || []).find((o) => o.id === a.ogretmen_profile_id)?.ad_soyad || 'başka bir öğretmen'
      return {
        aciklama: `bu öğrencinin her hafta ${GUNLER[a.gun]} günü ${saatGoster(a.baslangic_saat)}–${saatGoster(a.bitis_saat)} arası "${ogrtAdi}" ile haftalık bire bir dersi var`,
      }
    }
  }

  for (const y of yoklamalar) {
    if (y.atama_id) continue // sadece diğer TEK SEFERLİK derslerle karşılaştırılır
    if (y.durum === 'gelmedi') continue
    if (y.tarih !== tarih) continue
    if (!y.baslangic_saat || !y.bitis_saat) continue
    if (!araliklarCakisiyorMu(baslangic, bitis, y.baslangic_saat, y.bitis_saat)) continue
    if (y.ogretmen_profile_id === ogretmenId) {
      const ogrAdi = ogrenciAdMap.get(y.ogrenci_id) || 'başka bir öğrenci'
      return {
        aciklama: `bu öğretmenin ${tarih} tarihinde ${saatGoster(y.baslangic_saat)}–${saatGoster(y.bitis_saat)} arası "${ogrAdi}" ile başka bir tek seferlik dersi var`,
      }
    }
    if (ogrenciId && y.ogrenci_id === ogrenciId) {
      const ogrtAdi = (ogretmenler || []).find((o) => o.id === y.ogretmen_profile_id)?.ad_soyad || 'başka bir öğretmen'
      return {
        aciklama: `bu öğrencinin ${tarih} tarihinde ${saatGoster(y.baslangic_saat)}–${saatGoster(y.bitis_saat)} arası "${ogrtAdi}" ile başka bir tek seferlik dersi var`,
      }
    }
  }

  return null
}

function DersEkleForm({
  siniflar,
  ogretmenler,
  program,
  taslaklar,
  onEklendi,
  doldurBilgisi,
  duzenlenenDers,
  onDuzenlemeBitti,
  // Müsaitlik tablosundaki tarih ok/kutusu her değiştiğinde güncellenen değer
  // (bkz. DersProgrami() bileşenindeki musaitlikTarihi state'i) — bu formda
  // ayrı bir Tarih alanı yok (sınıf dersleri belirli bir tarihe değil, haftanın
  // GÜNÜNE göre tekrar eder), o yüzden en yakın karşılığı olarak, seçilen
  // tarihin haftanın hangi gününe denk geldiği "Günler" seçimine otomatik
  // yansıtılır (kullanıcı isteğiyle eklendi — Bire Bir sayfasındaki Tarih
  // senkronuyla aynı mantık).
  musaitlikTarihi,
  // Taslak Modu — sayfa üstündeki anahtar açık VE bir plan adı girilmişse,
  // aşağıdaki "Ekle" butonu artık canlı programa değil, taslaklar tablosuna,
  // bu isimle etiketlenerek kaydeder (bkz. DersProgrami() bileşenindeki
  // taslakModuAcik/aktifPlanAdi state'i).
  taslakModuAcik = false,
  aktifPlanAdi = '',
}) {
  const { profile } = useAuth()
  const [sinifId, setSinifId] = useState('')
  const [dersAdi, setDersAdi] = useState('')
  const [ogretmenId, setOgretmenId] = useState('')
  // Birden fazla gün seçilebilir ("bütün haftayı tek seferde ekle/taslağa
  // kaydet" isteğiyle eklendi) — düzenleme modunda ise tek bir kayıt
  // güncellendiği için tek gün seçilebilir hale getiriliyor (gunSecToggle).
  const [seciliGunler, setSeciliGunler] = useState([])
  const [baslangic, setBaslangic] = useState('')
  const [bitis, setBitis] = useState('')
  // Opsiyonel: "bu ders hangi tarihten itibaren geçerli olsun" — boş
  // bırakılırsa mevcut davranış (eklendiği andan itibaren, bkz.
  // musaitlikIcinProgram'daki created_at kuralı). Doldurulursa, örn. bugün
  // Cumartesiyse ve "gelecek Cumartesi"ye (haftaya) özel bir ders eklemek
  // istiyorsak, buraya o tarihi yazınca ders bugüne sızmaz, sadece o tarihten
  // itibaren her haftanın o gününde görünür.
  const [baslangicTarihi, setBaslangicTarihi] = useState('')
  // "Bu bir sınav" — işaretlenirse bu ders saati (TYT/AYT Deneme, Konu Analiz
  // vb.) normal devamsızlık istatistiklerinden AYRI tutulur, Yoklama
  // Raporu'nda kendi "Sınav Katılımı" özetinde gösterilir (kullanıcı
  // isteğiyle eklendi).
  const [sinavMi, setSinavMi] = useState(false)
  const [sinavTuru, setSinavTuru] = useState('tyt_deneme')
  const [hata, setHata] = useState('')
  const [basari, setBasari] = useState('')
  const [gonderiliyor, setGonderiliyor] = useState(false)
  // Taslağa kaydederken, canlı programda aynı sınıfın/öğretmenin o saatte
  // zaten bir dersi varsa — bu artık SERT bir engel değil (bkz.
  // taslagaKaydet()'teki ilgili not), "Evet, yine de taslağa ekle" ile
  // geçilebilen bir uyarı. MusaitlikTablosu.jsx'teki hpSinifUyarisi ile
  // aynı mantık, bu forma özel kopyası.
  const [sinifTaslakUyarisi, setSinifTaslakUyarisi] = useState('')
  // "Birleşik Sınıf Dersi" — bu dersi seçilen sınıfla AYNI ANDA, aynı
  // öğretmenden alan başka sınıf(lar) da varsa buradan işaretlenir (ör. 9-A ve
  // 9-B'nin birleşip tek ders almasi). Sadece ekleme sırasında sunulur, mevcut
  // bir dersi düzenlerken (duzenleModu) gösterilmez.
  const [birlesikSiniflar, setBirlesikSiniflar] = useState([])
  const sinifSelectRef = useRef(null)
  const duzenleModu = !!duzenlenenDers

  function birlesikSinifToggle(id) {
    setBirlesikSiniflar((mevcut) =>
      mevcut.includes(id) ? mevcut.filter((x) => x !== id) : [...mevcut, id]
    )
  }

  // Düzenleme modunda tek bir kayıt güncelleniyor, o yüzden gün TEK
  // seçilebilir (tıklanan gün direkt seçili günün yerine geçer) — ekleme
  // modunda ise birden fazla gün birikmeli seçilebilir (bkz. SinifDetay.jsx'teki
  // aynı desen).
  function gunSecToggle(g) {
    if (duzenleModu) {
      setSeciliGunler([g])
      return
    }
    setSeciliGunler((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
  }

  // Müsaitlik tablosunda boş bir hücreye tıklanınca, üstten gelen öğretmen/gün/
  // saat bilgisiyle formu otomatik doldurur ve sınıf seçimine odaklanır (sınıf
  // bilgisi müsaitlik tablosundan gelmediği için elle seçilmesi gerekiyor).
  useEffect(() => {
    if (!doldurBilgisi) return
    setOgretmenId(doldurBilgisi.ogretmenId)
    // Hücreden gelen öğretmenin branşı varsa ders adını da otomatik dolduruyoruz.
    const secilen = ogretmenler.find((o) => o.id === doldurBilgisi.ogretmenId)
    if (secilen?.brans) setDersAdi(secilen.brans)
    setSeciliGunler([doldurBilgisi.gun])
    setBaslangic(doldurBilgisi.baslangic)
    // Müsaitlik tablosundaki hücreler 30dk'lık dilimler olsa da, dersler genelde
    // 45dk sürdüğü için tıklanan dilimin kendi bitişini değil, her zaman
    // başlangıç + 45dk'yı öneriyoruz.
    setBitis(saateDakikaEkle(doldurBilgisi.baslangic, 45))
    setHata('')
    setBasari('')
    sinifSelectRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doldurBilgisi])

  // Müsaitlik tablosundaki ◀/▶ ok ya da tarih kutusuyla tarih değiştirildiğinde
  // (bir hücreye tıklamadan), "Günler" seçimini o tarihin haftanın hangi
  // gününe denk geldiğine otomatik ayarlar — elle iki yerde ayrı ayrı
  // değiştirmeye gerek kalmasın diye (kullanıcı isteğiyle eklendi). Mevcut bir
  // dersi düzenlerken (duzenleModu) dokunulmuyor — o zaten kendi gününü
  // yukarıdaki duzenlenenDers effect'inden alıyor.
  useEffect(() => {
    if (!musaitlikTarihi || duzenleModu) return
    const g = gunNumaraTarihten(musaitlikTarihi)
    if (g) setSeciliGunler([g])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [musaitlikTarihi])

  // Tablodaki "Düzenle" ile mevcut bir ders saati seçildiğinde, formu o dersin
  // güncel bilgileriyle doldurur ve "ekleme" değil "güncelleme" moduna geçirir.
  useEffect(() => {
    if (!duzenlenenDers) return
    setSinifId(duzenlenenDers.sinif_id || '')
    setDersAdi(duzenlenenDers.ders_adi || '')
    setOgretmenId(duzenlenenDers.ogretmen_profile_id || '')
    setSeciliGunler([duzenlenenDers.gun])
    setBaslangic(saatKisalt(duzenlenenDers.baslangic_saat) || '')
    setBitis(saatKisalt(duzenlenenDers.bitis_saat) || '')
    setBaslangicTarihi(duzenlenenDers.baslangic_tarihi || '')
    setSinavMi(!!duzenlenenDers.sinav_mi)
    setSinavTuru(duzenlenenDers.sinav_turu || 'tyt_deneme')
    setHata('')
    setBasari('')
    requestAnimationFrame(() => {
      document.getElementById('ders-ekle-formu')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duzenlenenDers])

  function iptalEt() {
    setSinifId('')
    setDersAdi('')
    setOgretmenId('')
    setBaslangic('')
    setBitis('')
    setBaslangicTarihi('')
    setBirlesikSiniflar([])
    setSeciliGunler([])
    setSinavMi(false)
    setSinavTuru('tyt_deneme')
    setHata('')
    setBasari('')
    onDuzenlemeBitti()
  }

  async function ekle(e) {
    e.preventDefault()
    setHata('')
    if (!sinifId || seciliGunler.length === 0 || !baslangic || !bitis) {
      setHata('Lütfen sınıf, en az bir gün ve saat aralığını doldurun.')
      return
    }
    if (baslangic >= bitis) {
      setHata('Başlangıç saati bitiş saatinden önce olmalı.')
      return
    }

    // Taslak Modu açıkken (sayfa üstündeki anahtar), "Ekle" butonu ASLA canlı
    // programa yazmaz — plan adı doluysa taslagaKaydet()'e devreder (o
    // fonksiyon hem canlıya hem bekleyen taslaklara karşı çakışma kontrolü
    // yapar ve aktifPlanAdi'yı satıra damgalar); plan adı BOŞSA da (anahtar
    // açık göründüğü halde plan adı unutulmuşsa) sessizce canlıya düşmek
    // yerine net bir hatayla durdurulur — "anahtar açık ama hiçbir yere
    // eklenmedi" her zaman "anahtar açık ama yanlışlıkla canlıya eklendi"den
    // daha güvenlidir.
    if (!duzenleModu && taslakModuAcik) {
      if (!aktifPlanAdi.trim()) {
        setHata('Taslak Modu açık — devam etmeden önce üstteki kutuya bir plan adı yazın (yoksa hiçbir yere eklenmez).')
        return
      }
      await taslagaKaydet()
      return
    }

    // Düzenleme modunda birleştirme yok (mevcut bir dersi düzenlerken sadece
    // kendi sınıfı kontrol edilir) ve gün TEK olarak kalır (gunSecToggle bunu
    // zaten [g] ile sınırlıyor); yeni eklemede ise "Birleşik ders mi?" ile
    // işaretlenen her sınıf VE seçilen her gün AYRI AYRI çakışma kontrolünden
    // geçer — bütün haftayı tek seferde eklerken bir gün çakışsa bile
    // diğerlerini gizlice atlamamak için.
    const hedefSiniflar = duzenleModu ? [sinifId] : [sinifId, ...birlesikSiniflar]
    const gunler = seciliGunler
    for (const g of gunler) {
      for (const hedefSinifId of hedefSiniflar) {
        const cakisma = cakismaBul(
          { sinifId, gun: Number(g), baslangic, bitis, ogretmenId, hedefSinifId },
          program,
          duzenleModu ? duzenlenenDers.id : null
        )
        if (cakisma) {
          const hedefAdi = siniflar.find((s) => s.id === hedefSinifId)?.ad
          if (cakisma.tur === 'ogretmen') {
            setHata(
              `Çakışma var: bu öğretmen ${cakisma.gun} günü ${cakisma.saat} arasında zaten "${cakisma.dersAdi || cakisma.sinifAdi}" dersinde.`
            )
          } else {
            setHata(
              `Çakışma var: ${hedefAdi ? `"${hedefAdi}" sınıfının` : 'bu sınıfın'} ${cakisma.gun} günü ${cakisma.saat} arasında zaten "${cakisma.dersAdi || 'başka bir'}" dersi var.`
            )
          }
          return
        }
      }
    }

    setGonderiliyor(true)
    // Birleşik ders (birlesikSiniflar dolu) ise aynı grupId'yle TEK seferde
    // birden fazla satır ekleniyor — bu sayede henüz eklenmemiş kardeş
    // satırlar bu isteğin çakışma kontrolünde görünmüyor, yani birbirlerine
    // "çakışma" olarak sayılmıyorlar (bkz. SinifDetay.jsx'teki aynı desen).
    // Birden fazla gün seçildiyse de aynı mantıkla TEK istekte hepsi eklenir.
    const grupId = !duzenleModu && birlesikSiniflar.length > 0 ? crypto.randomUUID() : null
    const veriUret = (hedefSinifId, g) => ({
      sinif_id: hedefSinifId,
      gun: Number(g),
      baslangic_saat: baslangic,
      bitis_saat: bitis,
      ders_adi: dersAdi.trim() ? ilkHarfleriBuyukYap(dersAdi.trim()) : null,
      ogretmen_profile_id: ogretmenId || null,
      birlesik_grup_id: grupId,
      // Boşsa null — mevcut davranış (musaitlikIcinProgram'da created_at
      // esas alınır, yani "eklendiği andan itibaren"). Doluysa, "hangi
      // tarihten itibaren geçerli" olarak bu tarih esas alınır (bkz. o
      // useMemo'daki güncellenmiş kural).
      baslangic_tarihi: baslangicTarihi || null,
      // "Bu bir sınav" işaretliyse tür de kaydedilir — Yoklama Raporu ve
      // Öğrenci Zaman Çizelgesi bu dersi normal devamsızlıktan ayrı, "Sınav
      // Katılımı" özetinde gösterir.
      sinav_mi: sinavMi,
      sinav_turu: sinavMi ? sinavTuru : null,
    })
    // ÖNEMLİ (kullanıcı isteği — güvenlik düzeltmesi): "Düzenle" artık AYNI
    // kaydı yerinde güncellemiyor. Eskiden öyle yapıyordu, ama bu, o ders
    // saatinde GEÇMİŞTE zaten alınmış yoklamaları da (Öğretmen Ekstresi'ndeki
    // ücret/kayıt hesabı dahil) sessizce yeni bilgiye taşıyordu — çünkü Ekstre
    // hesaplaması her zaman o kaydın GÜNCEL haline canlı bakıyor. Örn. sadece
    // "bundan sonra bu dersi X değil Y versin" demek isteyen bir kullanıcı,
    // farkında olmadan X'in geçmişte zaten verdiği dersleri de Y'ye
    // devretmiş oluyordu.
    //
    // Artık burada da, tıpkı normal haftalık güncellemede ("Sil" + "Ekle" /
    // Taslak Modu) olduğu gibi: eski kayıt SADECE BUGÜNDEN İTİBAREN pasife
    // alınıyor (geçmiş asla etkilenmiyor, geçmişte alınmış yoklamalar hep
    // eski kayda ve dolayısıyla eski bilgiye bağlı kalıyor), ve girilen yeni
    // bilgilerle TAMAMEN AYRI, yeni bir kayıt ekleniyor (bugünden itibaren
    // geçerli). Böylece "Düzenle" butonu da artık normal haftalık
    // güncelleme kadar güvenli — geçmişe asla dokunmuyor.
    let error = null
    if (duzenleModu) {
      const eskiId = duzenlenenDers.id
      const { error: pasifHata } = await supabase
        .from('ders_programi')
        .update({ aktif: false, pasif_tarihi: yerelBugunTarihi() })
        .eq('id', eskiId)
      if (pasifHata) {
        error = pasifHata
      } else {
        const { error: ekleHata } = await supabase.from('ders_programi').insert(veriUret(sinifId, gunler[0]))
        if (ekleHata) {
          // Yeni kayıt eklenemedi — eskiyi geri aktif yap, "düzenleme
          // yarıda kaldı, ders programdan tamamen kayboldu" gibi bozuk bir
          // duruma düşülmesin.
          await supabase.from('ders_programi').update({ aktif: true, pasif_tarihi: null }).eq('id', eskiId)
          error = ekleHata
        }
      }
    } else {
      const sonuc = await supabase
        .from('ders_programi')
        .insert(gunler.flatMap((g) => hedefSiniflar.map((h) => veriUret(h, g))))
      error = sonuc.error
    }
    setGonderiliyor(false)
    if (error) {
      setHata('Hata: ' + error.message)
    } else {
      if (duzenleModu) {
        setSinifId('')
        setDersAdi('')
        setOgretmenId('')
        setBaslangic('')
        setBitis('')
        setBaslangicTarihi('')
        setSeciliGunler([])
        setSinavMi(false)
        setSinavTuru('tyt_deneme')
        onDuzenlemeBitti()
      } else {
        setBaslangic('')
        setBitis('')
        setBaslangicTarihi('')
        setDersAdi('')
        setBirlesikSiniflar([])
        setSeciliGunler([])
        setSinavMi(false)
        setSinavTuru('tyt_deneme')
      }
      onEklendi()
    }
  }

  // Formu doldurup henüz kesinleşmemiş bir ders saati için "Taslağa Kaydet" —
  // gerçek programa hemen eklemez, taslaklar tablosuna kaydeder. Yayınlanırken
  // (Taslaklarım listesinden) çakışma TEKRAR kontrol edilir (program o zamana
  // kadar değişmiş olabilir) — AMA taslağı kaydederken de, hem GERÇEK programla
  // hem BEKLEYEN diğer taslaklarla çakışıp çakışmadığı burada da kontrol edilir,
  // "haftalık programı taslakta kurup sonunda topluca yayınlayacağım, arada
  // birbiriyle çakışan taslaklar oluşmasın" isteği için.
  // zorlaEkle=true: kullanıcı "Evet, yine de taslağa ekle" demiş — bu
  // durumda canlı programla çakışma kontrolü (aşağıdaki canliCakisma) tekrar
  // SORULMAZ, ama taslak-taslak çakışma kontrolü (aynı plan içindeki diğer
  // bekleyen taslaklarla) yine de çalışır — bkz. aşağıdaki not.
  async function taslagaKaydet(zorlaEkle = false) {
    setHata('')
    setBasari('')
    if (!zorlaEkle) setSinifTaslakUyarisi('')
    if (!sinifId || seciliGunler.length === 0 || !baslangic || !bitis) {
      setHata('Lütfen sınıf, en az bir gün ve saat aralığını doldurun.')
      return
    }
    // Birleşik ders taslak akışında henüz desteklenmiyor — taslak tablosu tek
    // bir sinif_id tutuyor, yayınlarken de tek satır oluşturuluyor. Yanlışlıkla
    // sadece ana sınıfın taslağa kaydedilip birleştirilen diğer sınıf(lar)ın
    // sessizce kaybolmasını önlemek için burada durduruluyor.
    if (birlesikSiniflar.length > 0) {
      setHata('Birleşik ders taslağa kaydedilemez — lütfen doğrudan "Ekle" butonunu kullanın.')
      return
    }
    // Geçmiş bir tarih için taslak oluşturmak mantıksız (o gün zaten geçti) —
    // kullanıcı isteğiyle engellendi. Günlük Müsaitlik'teki tarih seçicisi
    // geçmişteyken bu formun Gün seçimi de o tarihe göre önerildiği için, aynı
    // kontrolü burada da yapıyoruz.
    if (musaitlikTarihi && musaitlikTarihi < yerelBugunTarihi()) {
      setHata('Geçmiş bir tarih için taslak oluşturulamaz. Lütfen Günlük Müsaitlik üzerinde bugün veya daha ileri bir tarih seçin.')
      return
    }
    // Bu taslak hangi plana kaydedilecekse (Taslak Modu açıksa isimli plana,
    // kapalıysa "Taslağa Kaydet" ile isimsiz/null plana), çakışma kontrolü
    // SADECE o plana ait diğer taslaklara karşı yapılır — farklı isimli
    // planlar birbirinden bağımsızdır, "fafa" planı "deneme" planındaki bir
    // taslakla asla çakışma sayılmaz.
    const hedefPlanAdi = taslakModuAcik && aktifPlanAdi.trim() ? aktifPlanAdi.trim() : null
    // Bekleyen "sinif" taslaklarını (sadece AYNI plana ait olanları),
    // cakismaBul'un anladığı program-satırı şekline çeviriyoruz — böylece aynı
    // fonksiyonu hem gerçek programa hem taslaklara karşı çalıştırabiliyoruz,
    // ayrı bir kontrol mantığı yazmaya gerek kalmadan.
    const taslakSatirlari = taslaklar
      .filter((t) => t.tur === 'sinif' && (t.plan_adi || null) === hedefPlanAdi)
      .map((t) => ({
        sinif_id: t.veri.sinif_id,
        sinif_adi: siniflar.find((s) => s.id === t.veri.sinif_id)?.ad,
        gun: t.veri.gun,
        baslangic_saat: t.veri.baslangic_saat,
        bitis_saat: t.veri.bitis_saat,
        ders_adi: t.veri.ders_adi,
        ogretmen_profile_id: t.veri.ogretmen_profile_id,
      }))
    // Aynı plana ait bekleyen "sinif_kaldir" (kaldırma) taslakları olan
    // ders_programi satırlarını çakışma kontrolünden hariç tutuyoruz — o
    // dersler zaten kaldırılmak üzere işaretli, "hâlâ orada" sayıp yanlış
    // çakışma hatası vermemek için.
    const kaldirilacakDersIdleri = new Set(
      taslaklar
        .filter((t) => t.tur === 'sinif_kaldir' && (t.plan_adi || null) === hedefPlanAdi)
        .map((t) => t.veri?.ders_programi_id)
        .filter(Boolean)
    )
    const programHaricKaldirilacaklar = program.filter((p) => !kaldirilacakDersIdleri.has(p.id))
    for (const g of seciliGunler) {
      // ÖNEMLİ DÜZELTME: canlı programla çakışma artık SERT bir engel değil,
      // "Evet, yine de taslağa ekle" ile geçilebilen bir uyarı (bkz. yukarıdaki
      // sinifTaslakUyarisi state'i — MusaitlikTablosu.jsx'teki hpSinifUyarisi
      // ile aynı mantık). Kullanıcı isteğiyle: taslak kurmanın amacı zaten
      // mevcut programı değiştirmek, bu yüzden "canlı programda şu an burada
      // bir ders var" tek başına dead-end bir hata OLMAMALI. Gerçek güvenlik
      // ağı burada değil — plan YAYINLANIRKEN (yayinla()) hem canlı programla
      // hem bu planın "sinif_kaldir" taslaklarıyla tam kapsamlı bir çakışma
      // kontrolü ayrıca yapılıyor, o yüzden burayı yumuşatmak yayınlanan
      // veride çift rezervasyon riski yaratmıyor.
      if (!zorlaEkle) {
        const canliCakisma = cakismaBul({ sinifId, gun: Number(g), baslangic, bitis, ogretmenId }, programHaricKaldirilacaklar)
        if (canliCakisma) {
          setSinifTaslakUyarisi(
            canliCakisma.tur === 'ogretmen'
              ? `Bu öğretmen ${canliCakisma.gun} günü ${canliCakisma.saat} arasında canlı programda zaten "${canliCakisma.dersAdi || canliCakisma.sinifAdi}" dersinde`
              : `Bu sınıfın ${canliCakisma.gun} günü ${canliCakisma.saat} arasında canlı programda zaten "${canliCakisma.dersAdi || 'başka bir'}" dersi var`
          )
          return
        }
      }
      const taslakCakisma = cakismaBul({ sinifId, gun: Number(g), baslangic, bitis, ogretmenId }, taslakSatirlari)
      if (taslakCakisma) {
        setHata(
          taslakCakisma.tur === 'ogretmen'
            ? `Bu, taslaklarınızdan biriyle çakışıyor: bu öğretmenin ${taslakCakisma.gun} günü ${taslakCakisma.saat} arasında zaten "${taslakCakisma.dersAdi || taslakCakisma.sinifAdi}" adında bekleyen bir taslağı var.`
            : `Bu, taslaklarınızdan biriyle çakışıyor: bu sınıfın ${taslakCakisma.gun} günü ${taslakCakisma.saat} arasında zaten "${taslakCakisma.dersAdi || 'başka bir'}" adında bekleyen bir taslağı var.`
        )
        return
      }
    }
    setGonderiliyor(true)
    // Birden fazla gün seçilmişse (ör. bütün hafta), her gün için AYRI bir
    // taslak satırı TEK seferde ekleniyor — yayınlama (yayinla) hâlâ her
    // taslağı tek tek (bir gün = bir satır) işliyor, burada değişen sadece
    // kaç taslak satırı birden oluşturulduğu.
    const kayitlar = seciliGunler.map((g) => ({
      tur: 'sinif',
      veri: {
        sinif_id: sinifId,
        gun: Number(g),
        baslangic_saat: baslangic,
        bitis_saat: bitis,
        ders_adi: dersAdi.trim() ? ilkHarfleriBuyukYap(dersAdi.trim()) : null,
        ogretmen_profile_id: ogretmenId || null,
        baslangic_tarihi: baslangicTarihi || null,
        sinav_mi: sinavMi,
        sinav_turu: sinavMi ? sinavTuru : null,
      },
      olusturan_profile_id: profile?.id,
      // Taslak Modu açıksa (bkz. yukarıdaki ekle() içindeki yönlendirme), her
      // satır aynı isimli plana damgalanır — kapalıysa (elle "Taslağa Kaydet"
      // ile) plansız/isimsiz kalır, eskisi gibi.
      plan_adi: hedefPlanAdi,
    }))
    const { error } = await supabase.from('taslaklar').insert(kayitlar)
    setGonderiliyor(false)
    if (error) setHata('Hata: ' + error.message)
    else {
      const planNotu = taslakModuAcik && aktifPlanAdi.trim() ? ` "${aktifPlanAdi.trim()}" planına eklendi.` : ''
      setBasari(
        kayitlar.length > 1
          ? `✓ ${kayitlar.length} gün için taslağa kaydedildi.${planNotu} Aşağıdaki "Taslaklarım" listesinden yayınlayabilirsiniz.`
          : `✓ Taslağa kaydedildi.${planNotu} Aşağıdaki "Taslaklarım" listesinden yayınlayabilirsiniz.`
      )
      setSinifTaslakUyarisi('')
      onEklendi()
    }
  }

  // "Evet, yine de taslağa ekle" — sinifTaslakUyarisi gösterilirken tıklanır,
  // taslagaKaydet(true) ile canlı-program kontrolü tekrar sorulmadan devam
  // eder (taslak-taslak çakışma kontrolü hâlâ çalışır) — bkz.
  // MusaitlikTablosu.jsx'teki hpSinifUyarisinaRagmenEkle ile aynı desen.
  function sinifTaslakUyarisinaRagmenEkle() {
    setSinifTaslakUyarisi('')
    taslagaKaydet(true)
  }

  return (
    <form id="ders-ekle-formu" onSubmit={ekle} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
      <p className="font-semibold text-gray-700 mb-1">{duzenleModu ? 'Dersi Düzenle' : 'Yeni Ders Saati Ekle'}</p>
      {!duzenleModu && taslakModuAcik && aktifPlanAdi.trim() && (
        <p className="text-xs text-orange-600 bg-orange-50 border border-orange-100 rounded-lg px-2.5 py-1.5 mb-3">
          📋 Taslak Modu açık — eklenen ders "{aktifPlanAdi.trim()}" planına kaydedilecek (canlı programa değil).
        </p>
      )}
      <div className="flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">Sınıf</label>
          <select
            ref={sinifSelectRef}
            value={sinifId}
            onChange={(e) => setSinifId(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue bg-white"
          >
            <option value="">Seçiniz...</option>
            {siniflar.map((s) => (
              <option key={s.id} value={s.id}>{s.ad}</option>
            ))}
          </select>
        </div>
        <div className="flex-1 min-w-[160px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">Ders Adı</label>
          <input
            list="ders-onerileri-global"
            value={dersAdi}
            onChange={(e) => setDersAdi(e.target.value)}
            placeholder="örn. Matematik"
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue"
          />
          <datalist id="ders-onerileri-global">
            {DERS_ONERILERI.map((d) => <option key={d} value={d} />)}
          </datalist>
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">Öğretmen</label>
          <select
            value={ogretmenId}
            onChange={(e) => {
              const yeniOgretmenId = e.target.value
              setOgretmenId(yeniOgretmenId)
              // Öğretmen seçilince ders adını onun branşıyla otomatik dolduruyoruz
              // (her öğretmene zaten bir branş atanmış) — yanlışsa elle değiştirilebilir.
              const secilen = ogretmenler.find((o) => o.id === yeniOgretmenId)
              if (secilen?.brans) setDersAdi(secilen.brans)
            }}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue bg-white"
          >
            <option value="">Seçiniz...</option>
            {/* Düzenlenen ders, pasif yapılmış bir öğretmene aitse (ogretmenler
                listesi sadece aktif öğretmenleri içeriyor) o öğretmen seçeneklerde
                hiç görünmez ve value hiçbir <option>'a karşılık gelmeyip boş
                kalır -- bunu önlemek için mevcut atamayı "(pasif)" etiketiyle
                ayrıca ekliyoruz. */}
            {duzenleModu && duzenlenenDers?.ogretmen_profile_id && !ogretmenler.some((o) => o.id === duzenlenenDers.ogretmen_profile_id) && (
              <option value={duzenlenenDers.ogretmen_profile_id}>{(duzenlenenDers.ogretmen_adi || 'Bilinmeyen öğretmen') + ' (pasif)'}</option>
            )}
            {ogretmenler.map((o) => (
              <option key={o.id} value={o.id}>{o.brans ? `${o.ad_soyad} — ${o.brans}` : o.ad_soyad}</option>
            ))}
          </select>
        </div>
        <div className="min-w-[220px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {duzenleModu ? 'Gün' : 'Günler (birden fazla seçilebilir)'}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {GUNLER.slice(1).map((g, i) => {
              const gunNo = i + 1
              const secili = seciliGunler.includes(gunNo)
              return (
                <button
                  key={gunNo}
                  type="button"
                  onClick={() => gunSecToggle(gunNo)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    secili ? 'bg-navy text-white border-navy' : 'bg-white text-gray-600 border-gray-200 hover:border-navy'
                  }`}
                >
                  {GUNLER_KISA[gunNo]}
                </button>
              )
            })}
          </div>
        </div>
        <div className="min-w-[110px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">Başlangıç</label>
          <input
            type="time"
            value={baslangic}
            onChange={(e) => setBaslangic(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue"
          />
        </div>
        <div className="min-w-[110px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">Bitiş</label>
          <input
            type="time"
            value={bitis}
            onChange={(e) => setBitis(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue"
          />
        </div>
        <div className="min-w-[160px]">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Başlangıç Tarihi <span className="text-gray-400 font-normal">(opsiyonel)</span>
          </label>
          <input
            type="date"
            value={baslangicTarihi}
            onChange={(e) => setBaslangicTarihi(e.target.value)}
            title="Boş bırakırsanız ders bugünden itibaren (eklendiği andan itibaren) geçerli olur. Doldurursanız, o tarihten önceki günlerde (bugün dahil) bu ders hiçbir yerde görünmez — ör. bugün Cumartesiyse ve derse sadece 'gelecek Cumartesi'den itibaren başlamasını istiyorsanız buraya o tarihi yazın."
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue"
          />
        </div>
        <div className="min-w-[200px]">
          <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={sinavMi}
              onChange={(e) => setSinavMi(e.target.checked)}
              className="rounded border-gray-300 text-orange focus:ring-orange"
            />
            Bu bir sınav
          </label>
          {sinavMi ? (
            <select
              value={sinavTuru}
              onChange={(e) => setSinavTuru(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue bg-white"
            >
              {SINAV_TURLERI.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-gray-400 leading-tight">
              İşaretlerseniz bu ders saati normal devamsızlıktan ayrı, "Sınav Katılımı" olarak sayılır.
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={gonderiliyor}
          className="bg-orange text-white font-semibold px-5 py-2 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {gonderiliyor
            ? duzenleModu
              ? 'Güncelleniyor...'
              : 'Ekleniyor...'
            : duzenleModu
            ? 'Güncelle'
            : taslakModuAcik && aktifPlanAdi.trim()
            ? seciliGunler.length > 1
              ? `${seciliGunler.length} Güne Plana Ekle`
              : 'Plana Ekle'
            : seciliGunler.length > 1
            ? `${seciliGunler.length} Güne Ekle`
            : 'Ekle'}
        </button>
        {duzenleModu ? (
          <button
            type="button"
            onClick={iptalEt}
            disabled={gonderiliyor}
            className="bg-white border border-gray-200 text-gray-600 font-semibold px-5 py-2 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            İptal
          </button>
        ) : (
          // Taslak Modu açıkken bu buton gereksiz — ana "Ekle" butonu zaten
          // aynı işi (plana kaydetme) yapıyor, iki ayrı buton kafa karıştırır.
          !(taslakModuAcik && aktifPlanAdi.trim()) && (
            <button
              type="button"
              // DİKKAT: onClick={taslagaKaydet} YAZILMAMALI — taslagaKaydet artık
              // bir zorlaEkle parametresi alıyor, onClick'e doğrudan referans
              // verilirse React tıklama event objesini ilk argüman olarak geçer
              // ve bu her zaman "truthy" olduğu için zorlaEkle=true sayılıp
              // canlı-program çakışma kontrolü YANLIŞLIKLA her tıklamada
              // atlanırdı. Bu yüzden argümansız çağıran bir ok fonksiyonu şart.
              onClick={() => taslagaKaydet()}
              disabled={gonderiliyor}
              className="bg-white border border-gray-200 text-gray-600 font-semibold px-5 py-2 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              Taslağa Kaydet
            </button>
          )
        )}
      </div>
      {/* Birleşik Sınıf Dersi — bu ders, yukarıda seçilen sınıfla AYNI ANDA,
          aynı öğretmenden bu işaretlenen sınıf(lar) için de birlikte
          oluşturulur (ör. 9-A ve 9-B'nin birleşip tek ders alması). Nadir bir
          durum olduğu için sadece yeni ders eklerken gösterilir, düzenlemede
          gösterilmez. */}
      {!duzenleModu && sinifId && siniflar.length > 1 && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="block text-sm font-medium text-gray-700 mb-1.5">
            Birleşik ders mi? <span className="text-gray-400 font-normal">(aynı anda başka sınıf(lar) ile birlikte alınıyorsa işaretleyin)</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {siniflar.filter((s) => s.id !== sinifId).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => birlesikSinifToggle(s.id)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                  birlesikSiniflar.includes(s.id)
                    ? 'bg-navy text-white border-navy'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {s.ad}
              </button>
            ))}
          </div>
        </div>
      )}
      {sinifTaslakUyarisi ? (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mt-3">
          <p className="text-sm text-yellow-800 mb-2">⚠ {sinifTaslakUyarisi}. Yine de taslağa eklemek ister misiniz?</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSinifTaslakUyarisi('')}
              className="flex-1 px-3 py-1.5 rounded-lg text-sm text-gray-600 bg-white border border-gray-200 hover:bg-gray-50"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={gonderiliyor}
              onClick={sinifTaslakUyarisinaRagmenEkle}
              className="flex-1 px-3 py-1.5 rounded-lg text-sm text-white bg-orange hover:opacity-90 disabled:opacity-50"
            >
              {gonderiliyor ? 'Ekleniyor...' : 'Evet, yine de taslağa ekle'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {hata && <p className="text-red-600 text-sm mt-3">{hata}</p>}
          {!hata && basari && <p className="text-green-600 text-sm mt-3">{basari}</p>}
        </>
      )}
    </form>
  )
}

// ============================================================================
// TASLAKLARIM (Ders Programı) — "Yeni Ders Saati Ekle" formundan "Taslağa
// Kaydet" ile biriktirilen, henüz gerçek programa eklenmemiş sınıf dersleri.
// Yönetici tek tek ya da hepsini birden "Yayınla" diyerek ders_programi
// tablosuna aktarabilir. Yayınlarken çakışma kontrolü TEKRAR çalıştırılır —
// taslak kaydedildikten sonra program değişmiş olabilir.
// ============================================================================
function TaslaklarimDersProgrami({ taslaklar, siniflar, ogretmenler, program, atamalar = [], yoklamalar = [], ogrenciAdMap = new Map(), onDegisti }) {
  const [gonderiliyorId, setGonderiliyorId] = useState(null)
  const [tumuGonderiliyor, setTumuGonderiliyor] = useState(false)
  const [hataMap, setHataMap] = useState({})

  const sinifAdi = (id) => siniflar.find((s) => s.id === id)?.ad || 'Bilinmeyen sınıf'
  const ogretmenAdi = (id) => ogretmenler.find((o) => o.id === id)?.ad_soyad || null
  const ogrenciAdi = (id) => ogrenciAdMap.get(id) || 'Bilinmeyen öğrenci'

  async function yayinla(t, opts = {}) {
    const v = t.veri
    // 28 Eylül'deki "sessiz kaldırma hatası"nın tekrarını BURADA, kaynağında
    // engellemek için eklendi: aşağıdaki basarisizKaldirmaIdleri, aynı toplu
    // yayın (tumunuYayinla) içinde az önce kaldırılamamış (0 satır eşleşmiş)
    // "sinif_kaldir" hedeflerinin id'lerini tutar — bu sayede eşleşen bir
    // "sinif" taslağı, artık hâlâ canlıda duran eski dersi "zaten kalkacaktı"
    // diye sessizce görmezden gelip üstüne eklenmez, gerçek bir çakışma
    // olarak işaretlenir (bkz. tumunuYayinla()'daki iki aşamalı yayın sırası).
    const basarisizKaldirmaIdleri = opts.basarisizKaldirmaIdleri || new Set()
    // "sinif_kaldir" türü: bu bir EKLEME değil, KALDIRMA taslağı — sil()
    // fonksiyonunda (Taslak Modu açıkken ✕ ikonuna basılınca) oluşturulur.
    // Yayınlamak burada "ders_programi"ye yeni satır eklemek değil, işaretli
    // dersi GERÇEKTEN soft-delete etmek (aktif=false) anlamına gelir — yani
    // silme işlemi ancak bu noktada, plan yayınlanınca gerçekleşir.
    if (t.tur === 'sinif_kaldir') {
      // ÖNEMLİ (28 Eylül vakasının kök nedeni): .update().eq('id', ...) hedef
      // satır artık yoksa (örn. elle/SQL ile silinmiş ya da id bir şekilde
      // bayatlamış) HATA FIRLATMAZ, sessizce 0 satırı günceller — önceden bu
      // durumda "başarılı" sayılıp taslak siliniyor, eski ders canlıda aktif
      // kalmaya devam ediyor, sonra eşleşen "sinif" taslağı da yayınlanınca
      // AYNI DERS İKİ KERE görünüyordu. Şimdi .select() ile kaç satırın
      // gerçekten değiştiğini kontrol ediyoruz — 0 ise bunu artık görünür bir
      // hata sayıyoruz, taslağı silmiyoruz.
      const { data, error } = await supabase
        .from('ders_programi')
        .update({ aktif: false, pasif_tarihi: yerelBugunTarihi() })
        .eq('id', v.ders_programi_id)
        .select('id')
      if (error) {
        setHataMap((h) => ({ ...h, [t.id]: 'Hata: ' + error.message }))
        return false
      }
      if (!data || data.length === 0) {
        setHataMap((h) => ({
          ...h,
          [t.id]: 'Hata: kaldırılacak ders artık veritabanında bulunamadı (muhtemelen başka bir yolla zaten değişmiş/silinmiş). Taslak silinmedi — lütfen Claude ile birlikte kontrol edin.',
        }))
        return false
      }
      await supabase.from('taslaklar').delete().eq('id', t.id)
      setHataMap((h) => {
        const yeni = { ...h }
        delete yeni[t.id]
        return yeni
      })
      return true
    }
    // Aşağıdaki üç dal, aslen BireBir.jsx'teki yayinla()'nın birebir aynısı —
    // "bire bir taslaklarını Ders Programı sayfasından yayınlayamıyorum, tek
    // yerden yayınlayayım" isteğiyle, aynı planın bire-bir/soru çözümü
    // taslakları artık BURADAN da yayınlanabiliyor (Bire Bir sayfasındaki
    // Taslaklarım bölümü de aynı şekilde çalışmaya devam ediyor, iki sayfa da
    // aynı taslaklar tablosunu okuyor).
    if (t.tur === 'bire_bir_haftalik') {
      const cakisma = bireBirHaftalikCakismaBul(
        { ogrenciId: v.ogrenci_id, ogretmenId: v.ogretmen_profile_id, gun: v.gun, baslangic: v.baslangic_saat, bitis: v.bitis_saat },
        program,
        atamalar,
        ogrenciAdMap,
        ogretmenler
      )
      if (cakisma) {
        setHataMap((h) => ({ ...h, [t.id]: `Çakışma var: ${cakisma.aciklama}.` }))
        return false
      }
      const { error } = await supabase.from('bire_bir_atamalari').insert({
        ogrenci_id: v.ogrenci_id,
        ogretmen_profile_id: v.ogretmen_profile_id,
        ders_ucreti: v.ders_ucreti,
        gun: v.gun,
        baslangic_saat: v.baslangic_saat,
        bitis_saat: v.bitis_saat,
      })
      if (error) {
        setHataMap((h) => ({ ...h, [t.id]: 'Hata: ' + error.message }))
        return false
      }
      await supabase.from('taslaklar').delete().eq('id', t.id)
      setHataMap((h) => {
        const yeni = { ...h }
        delete yeni[t.id]
        return yeni
      })
      return true
    }
    if (t.tur === 'soru_cozumu') {
      const { error } = await supabase.from('bire_bir_yoklama').insert({
        ogretmen_profile_id: v.ogretmen_profile_id,
        tur: 'soru_cozumu',
        tutar: 0,
        tarih: v.tarih,
        durum: 'geldi',
        baslangic_saat: v.baslangic_saat,
        bitis_saat: v.bitis_saat,
      })
      if (error) {
        setHataMap((h) => ({ ...h, [t.id]: 'Hata: ' + error.message }))
        return false
      }
      await supabase.from('taslaklar').delete().eq('id', t.id)
      setHataMap((h) => {
        const yeni = { ...h }
        delete yeni[t.id]
        return yeni
      })
      return true
    }
    if (t.tur === 'bire_bir_tekil') {
      if (v.baslangic_saat && v.bitis_saat) {
        const cakisma = bireBirTekilCakismaBul(
          { ogrenciId: v.ogrenci_id, ogretmenId: v.ogretmen_profile_id, tarih: v.tarih, baslangic: v.baslangic_saat, bitis: v.bitis_saat },
          program,
          atamalar,
          yoklamalar,
          ogrenciAdMap,
          ogretmenler
        )
        if (cakisma) {
          setHataMap((h) => ({ ...h, [t.id]: `Çakışma var: ${cakisma.aciklama}.` }))
          return false
        }
      }
      const ileriTarihli = v.tarih > yerelBugunTarihi()
      const { error } = await supabase.from('bire_bir_yoklama').insert({
        ogrenci_id: v.ogrenci_id,
        ogretmen_profile_id: v.ogretmen_profile_id,
        tutar: v.tutar,
        tarih: v.tarih,
        durum: ileriTarihli ? 'bekliyor' : 'geldi',
        baslangic_saat: v.baslangic_saat,
        bitis_saat: v.bitis_saat,
      })
      if (error) {
        setHataMap((h) => ({ ...h, [t.id]: 'Hata: ' + error.message }))
        return false
      }
      await supabase.from('taslaklar').delete().eq('id', t.id)
      setHataMap((h) => {
        const yeni = { ...h }
        delete yeni[t.id]
        return yeni
      })
      return true
    }
    // Aynı plana ait, bu sınıf taslağıyla birlikte "önce eskisini kaldır,
    // sonra yenisini ekle" olarak hazırlanmış bekleyen "sinif_kaldir"
    // taslakları varsa, onların hedeflediği ders_programi satırlarını
    // çakışma kontrolünden hariç tutuyoruz. Aksi halde kullanıcı zaten
    // "bu ders gidecek" diye işaretlediği eski dersi, henüz gerçekten
    // silinmediği (o da ancak yayınlanınca silinir) için hâlâ "orada"
    // sayıp yanlışlıkla "çakışma var" diyorduk — oysa kullanıcının niyeti
    // zaten değiştirmekti, gerçek bir çift-rezervasyon değildi.
    const ayniPlanKaldirilacakIdleri = new Set(
      (taslaklar || [])
        .filter((tk) => tk.tur === 'sinif_kaldir' && (tk.plan_adi || null) === (t.plan_adi || null))
        .map((tk) => tk.veri?.ders_programi_id)
        .filter(Boolean)
        // az önce aynı toplu yayın içinde kaldırılamadığı (0 satır eşleştiği)
        // doğrulanmış id'leri artık "kalkacak" sayıp hariç tutmuyoruz — eski
        // ders hâlâ canlıda duruyor demektir, gerçek bir çakışma olarak
        // değerlendirilmeli (bkz. yukarıdaki sinif_kaldir dalındaki not).
        .filter((id) => !basarisizKaldirmaIdleri.has(id))
    )
    const programHaricKaldirilacaklar = program.filter((p) => !ayniPlanKaldirilacakIdleri.has(p.id))
    const cakisma = cakismaBul(
      { sinifId: v.sinif_id, gun: v.gun, baslangic: v.baslangic_saat, bitis: v.bitis_saat, ogretmenId: v.ogretmen_profile_id },
      programHaricKaldirilacaklar
    )
    if (cakisma) {
      const mesaj =
        cakisma.tur === 'ogretmen'
          ? `Çakışma var: bu öğretmen ${cakisma.gun} günü ${cakisma.saat} arasında zaten "${cakisma.dersAdi || cakisma.sinifAdi}" dersinde.`
          : `Çakışma var: bu sınıfın ${cakisma.gun} günü ${cakisma.saat} arasında zaten "${cakisma.dersAdi || 'başka bir'}" dersi var.`
      setHataMap((h) => ({ ...h, [t.id]: mesaj }))
      return false
    }
    const bbCakisma = bireBirCakismaBul(v.gun, v.baslangic_saat, v.bitis_saat, v.ogretmen_profile_id, atamalar, yoklamalar, ogrenciAdMap)
    if (bbCakisma) {
      setHataMap((h) => ({ ...h, [t.id]: `Çakışma var: ${bbCakisma.aciklama}.` }))
      return false
    }
    const { error } = await supabase.from('ders_programi').insert({
      sinif_id: v.sinif_id,
      gun: v.gun,
      baslangic_saat: v.baslangic_saat,
      bitis_saat: v.bitis_saat,
      ders_adi: v.ders_adi,
      ogretmen_profile_id: v.ogretmen_profile_id,
      baslangic_tarihi: v.baslangic_tarihi || null,
      sinav_mi: !!v.sinav_mi,
      sinav_turu: v.sinav_mi ? v.sinav_turu : null,
    })
    if (error) {
      setHataMap((h) => ({ ...h, [t.id]: 'Hata: ' + error.message }))
      return false
    }
    await supabase.from('taslaklar').delete().eq('id', t.id)
    setHataMap((h) => {
      const yeni = { ...h }
      delete yeni[t.id]
      return yeni
    })
    return true
  }

  async function tekYayinla(t) {
    setGonderiliyorId(t.id)
    await yayinla(t)
    setGonderiliyorId(null)
    onDegisti()
  }

  async function sil(id) {
    if (!confirm('Bu taslağı silmek istediğinize emin misiniz?')) return
    await supabase.from('taslaklar').delete().eq('id', id)
    onDegisti()
  }

  // Bir plana ait TÜM taslakları tek seferde siler — "bu plandan vazgeçtim,
  // tek tek silmek yerine hepsini birden temizleyeyim" için.
  async function planiSil(liste, planAdi) {
    const adGoster = planAdi ? `"${planAdi}" planındaki` : 'isimsiz'
    if (
      !confirm(
        `${adGoster} TÜM taslakları (sınıf dersi, bire bir, soru çözümü — bu sayfada görünmeyen türler dahil, planın hepsi) silmek istediğinize emin misiniz? Bu işlem geri alınamaz.`
      )
    )
      return
    // ÖNEMLİ: eskiden sadece bu listede (bu sayfada görünen tur'larda) olan
    // taslaklar id'ye göre siliniyordu — bu yüzden "Planı Sil" derken, aynı
    // plan_adi'na sahip ama Bire Bir sayfasında eklenmiş bire_bir/soru_cozumu
    // taslakları arkada kalıp GÖRÜNMEDEN duruyordu. Artık planAdi'na göre
    // TÜM taslaklar (her tur) tek seferde siliniyor.
    if (planAdi) {
      await supabase.from('taslaklar').delete().eq('plan_adi', planAdi)
    } else {
      await supabase.from('taslaklar').delete().is('plan_adi', null)
    }
    onDegisti()
  }

  async function tumunuYayinla(liste = taslaklar) {
    setTumuGonderiliyor(true)
    let basarili = 0
    let basarisiz = 0
    // ÖNEMLİ (28 Eylül'deki "sessiz kaldırma" vakasının tekrarını engellemek
    // için): "sinif_kaldir" taslaklarını HER ZAMAN önce yayınlıyoruz, ondan
    // sonra geri kalanları (özellikle eşleşen "sinif" taslaklarını). Bir
    // kaldırma gerçekten başarısız olursa (yayinla() artık bunu 0-satır
    // kontrolüyle tespit ediyor), hedef id'sini basarisizKaldirmaIdleri'ne
    // ekliyoruz — bu sayede aynı planda o satırı "değiştirecek" eşleşen
    // "sinif" taslağı, eski dersin hâlâ canlıda durduğunu bilip onu
    // ÇAKIŞMA olarak işaretler, sessizce üstüne eklemez (eskiden bu kontrol
    // yoktu, eski ders aktif kalırken yenisi de eklenip aynı ders aynı
    // saatte iki kere görünebiliyordu).
    const kaldirListesi = liste.filter((t) => t.tur === 'sinif_kaldir')
    const digerListe = liste.filter((t) => t.tur !== 'sinif_kaldir')
    const basarisizKaldirmaIdleri = new Set()
    for (const t of kaldirListesi) {
      const sonuc = await yayinla(t)
      if (sonuc) basarili++
      else {
        basarisiz++
        if (t.veri?.ders_programi_id) basarisizKaldirmaIdleri.add(t.veri.ders_programi_id)
      }
    }
    for (const t of digerListe) {
      const sonuc = await yayinla(t, { basarisizKaldirmaIdleri })
      if (sonuc) basarili++
      else basarisiz++
    }
    setTumuGonderiliyor(false)
    onDegisti()
    if (basarisiz > 0) {
      alert(`${basarili} taslak yayınlandı, ${basarisiz} tanesi çakışma/hata nedeniyle yayınlanamadı (listede kırmızı olarak görünüyor).`)
    }
    // Yayın "başarılı" görünse bile son bir kez güvenlik kontrolü: okul
    // genelinde hâlâ aktif+çakışan ders var mı? (bkz. yukarıdaki fonksiyonun
    // başındaki açıklama — 28 Eylül'deki sessiz kaldırma hatasının tekrarını
    // yakalamak için eklendi.)
    const cakismalar = await yayinSonrasiCakismaBul(siniflar, ogretmenler)
    if (cakismalar.length > 0) {
      alert(
        `⚠️ UYARI: Yayın tamamlandı ama okul genelinde hâlâ ${cakismalar.length} çakışan aktif ders çifti bulundu! Bu, öğretmen programlarında birden fazla ders birden görünmesine yol açabilir.\n\nİlk birkaç örnek:\n${cakismalar
          .slice(0, 5)
          .join('\n')}\n\nLütfen bunu Claude'a (asistana) bildirip birlikte kontrol edin — hiçbir şeyi kendiniz silmeyin.`
      )
    }
  }

  if (taslaklar.length === 0) return null

  // Haftalık tablo görünümü — "bütün haftanın programını tek bir taslakta
  // görmek istiyorum" isteğiyle, taslaklar artık alt alta düz bir liste değil,
  // gerçek Ders Programı'ndaki gibi Pzt-Paz sütunlu bir haftalık tabloda,
  // her taslak kendi gününün sütununda (saate göre sıralı) gösteriliyor.
  //
  // Taslak Modu ile isim verilen planlar (plan_adi dolu olanlar) artık AYRI
  // gruplar halinde gösteriliyor — her plan kendi başlığı + "Planı Yayınla"
  // butonuyla, kendi haftalık tablosunda. İsimsiz (plan_adi boş, eski usul tek
  // tek "Taslağa Kaydet" ile oluşturulmuş) taslaklar en altta, tek bir ortak
  // "İsimsiz Taslaklar" grubunda kalmaya devam ediyor.
  function haftalikTabloOlustur(liste) {
    return GUNLER.slice(1).map((gunAdi, i) => {
      const gunNo = i + 1
      const gunTaslaklari = liste
        .filter((t) => t.veri.gun === gunNo)
        .sort((a, b) => (saatKisalt(a.veri.baslangic_saat) < saatKisalt(b.veri.baslangic_saat) ? -1 : 1))
      return { gunNo, gunAdi, gunTaslaklari }
    })
  }

  // bire_bir_tekil ve soru_cozumu taslakları haftanın GÜNÜNE değil, belirli bir
  // TARİHE bağlıdır (v.tarih) — haftalık gün-sütunlu tabloya girmezler, bunun
  // yerine aşağıda ayrı bir "tarihe bağlı" bölümde, tarihe göre gruplanarak,
  // her tarihin kendi "Günü Yayınla" butonuyla gösterilirler (BireBir.jsx'teki
  // aynı isimli fonksiyonla birebir aynı mantık).
  function tarihGruplariOlustur(tekilListe) {
    const tarihler = [...new Set(tekilListe.map((t) => t.veri.tarih))].sort()
    return tarihler.map((tarih) => ({
      tarih,
      tarihListe: tekilListe
        .filter((t) => t.veri.tarih === tarih)
        .sort((a, b) => (saatKisalt(a.veri.baslangic_saat) < saatKisalt(b.veri.baslangic_saat) ? -1 : 1)),
    }))
  }

  const planAdlari = [...new Set(taslaklar.filter((t) => t.plan_adi).map((t) => t.plan_adi))]
  const isimsizTaslaklar = taslaklar.filter((t) => !t.plan_adi)
  const gruplar = [
    ...planAdlari.map((ad) => ({ ad, liste: taslaklar.filter((t) => t.plan_adi === ad) })),
    ...(isimsizTaslaklar.length > 0 ? [{ ad: null, liste: isimsizTaslaklar }] : []),
  ]

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden mb-6">
      <div className="px-4 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-semibold text-gray-700">Taslaklarım ({taslaklar.length})</h2>
          <p className="text-xs text-gray-400 mt-0.5">Henüz gerçek programa eklenmemiş ders saatleri — haftalık görünümde, hazır olduğunda yayınlayın.</p>
        </div>
        <button
          type="button"
          onClick={() => tumunuYayinla()}
          disabled={tumuGonderiliyor}
          className="bg-navy text-white text-sm font-semibold px-4 py-1.5 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {tumuGonderiliyor ? 'Yayınlanıyor...' : 'Tümünü Yayınla'}
        </button>
      </div>
      {gruplar.map(({ ad, liste }) => (
        <div key={ad || '__isimsiz__'} className="border-b border-gray-100 last:border-b-0">
          <div className="px-4 py-2 bg-gray-50/60 flex items-center justify-between flex-wrap gap-2">
            <p className="text-sm font-semibold text-gray-600">
              {ad ? `📋 ${ad}` : 'İsimsiz Taslaklar'} <span className="text-gray-400 font-normal">({liste.length})</span>
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => tumunuYayinla(liste)}
                disabled={tumuGonderiliyor}
                className="text-navy text-xs font-semibold hover:underline disabled:opacity-50"
              >
                Planı Yayınla
              </button>
              <button
                type="button"
                onClick={() => planiSil(liste, ad)}
                disabled={tumuGonderiliyor}
                className="text-red-500 text-xs font-semibold hover:underline disabled:opacity-50"
              >
                Planı Sil
              </button>
            </div>
          </div>
          <div className="overflow-x-auto" style={{ touchAction: 'pan-x pan-y' }}>
            <div className="flex min-w-[980px] divide-x divide-gray-100">
              {haftalikTabloOlustur(liste).map(({ gunNo, gunAdi, gunTaslaklari }) => (
                <div key={gunNo} className="flex-1 min-w-[140px]">
                  <div className="bg-navy text-white px-2 py-2 text-xs font-semibold text-center sticky top-0">
                    <div>{gunAdi}</div>
                    {gunTaslaklari.length > 0 && (
                      <button
                        type="button"
                        onClick={() => tumunuYayinla(gunTaslaklari)}
                        disabled={tumuGonderiliyor}
                        className="mt-0.5 text-[10px] font-semibold text-orange-200 hover:text-white hover:underline disabled:opacity-50"
                      >
                        Günü Yayınla
                      </button>
                    )}
                  </div>
                  <div className="p-1.5 space-y-1.5 min-h-[70px]">
                    {gunTaslaklari.length === 0 ? (
                      <p className="text-[11px] text-gray-300 text-center py-3">—</p>
                    ) : (
                      gunTaslaklari.map((t) => {
                        const kaldirma = t.tur === 'sinif_kaldir'
                        // "Evet, tek yerden yayınlayayım" isteğiyle: aynı planın
                        // bire-bir HAFTALIK taslakları da (v.gun kullandıkları
                        // için sınıf taslaklarıyla aynı gün sütununa düşüyorlar)
                        // artık burada, mor bir kartla, öğrenci adıyla gösteriliyor.
                        const bireBir = t.tur === 'bire_bir_haftalik'
                        return (
                        <div
                          key={t.id}
                          className={
                            kaldirma
                              ? 'bg-red-50 border border-red-200 rounded-lg px-2 py-1.5'
                              : bireBir
                              ? 'bg-purple-50 border border-purple-200 rounded-lg px-2 py-1.5'
                              : 'bg-blue-50 border border-blue-100 rounded-lg px-2 py-1.5'
                          }
                        >
                          {kaldirma && (
                            <p className="text-[10px] font-bold text-red-600 leading-tight mb-0.5">❌ Kaldırılacak</p>
                          )}
                          {bireBir && (
                            <p className="text-[10px] font-bold text-purple-600 leading-tight mb-0.5">👤 Bire Bir</p>
                          )}
                          <p className={kaldirma ? 'text-xs font-semibold text-red-700 leading-tight line-through' : 'text-xs font-semibold text-navy leading-tight'}>
                            {bireBir ? ogrenciAdi(t.veri.ogrenci_id) : t.veri.ders_adi || sinifAdi(t.veri.sinif_id)}
                          </p>
                          {t.veri.sinav_mi && (
                            <p className="text-[10px] font-semibold text-orange-600 leading-tight">
                              📝 {SINAV_TURU_ETIKET[t.veri.sinav_turu] || 'Sınav'}
                            </p>
                          )}
                          {!bireBir && <p className="text-[11px] text-gray-500 leading-tight">{sinifAdi(t.veri.sinif_id)}</p>}
                          <p className="text-[11px] text-gray-400 leading-tight">
                            {saatGoster(t.veri.baslangic_saat)}–{saatGoster(t.veri.bitis_saat)}
                          </p>
                          {ogretmenAdi(t.veri.ogretmen_profile_id) && (
                            <p className="text-[11px] text-gray-400 leading-tight">{ogretmenAdi(t.veri.ogretmen_profile_id)}</p>
                          )}
                          {hataMap[t.id] && <p className="text-[11px] text-red-600 mt-1">{hataMap[t.id]}</p>}
                          <div className="flex items-center gap-2 mt-1">
                            <button
                              type="button"
                              onClick={() => tekYayinla(t)}
                              disabled={gonderiliyorId === t.id || tumuGonderiliyor}
                              className={
                                kaldirma
                                  ? 'text-[11px] text-red-600 font-semibold hover:underline disabled:opacity-50'
                                  : 'text-[11px] text-navy font-semibold hover:underline disabled:opacity-50'
                              }
                            >
                              {gonderiliyorId === t.id ? '...' : kaldirma ? 'Şimdi Kaldır' : 'Yayınla'}
                            </button>
                            <button
                              type="button"
                              onClick={() => sil(t.id)}
                              className="text-[11px] text-gray-400 hover:underline"
                            >
                              {kaldirma ? 'Vazgeç' : 'Sil'}
                            </button>
                          </div>
                        </div>
                        )
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
          {(() => {
            // Tarihe bağlı (bire_bir_tekil / soru_cozumu) taslaklar haftalık
            // gün tablosuna girmez — burada, aynı planın altında, ayrı bir
            // tarihe göre gruplu bölümde gösteriliyor.
            const tekilListe = liste.filter((t) => t.tur === 'bire_bir_tekil' || t.tur === 'soru_cozumu')
            if (tekilListe.length === 0) return null
            return (
              <div className="border-t border-gray-100">
                <div className="px-3 py-1.5 bg-gray-50/30">
                  <p className="text-[11px] font-semibold text-gray-400">Tarihe Bağlı Bire Bir / Soru Çözümü</p>
                </div>
                <div className="divide-y divide-gray-50">
                  {tarihGruplariOlustur(tekilListe).map(({ tarih, tarihListe }) => (
                    <div key={tarih} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <p className="text-xs font-semibold text-gray-500">
                          {new Date(tarih + 'T12:00:00').toLocaleDateString('tr-TR', { weekday: 'long', day: '2-digit', month: 'long' })}
                        </p>
                        <button
                          type="button"
                          onClick={() => tumunuYayinla(tarihListe)}
                          disabled={tumuGonderiliyor}
                          className="text-navy text-xs font-semibold hover:underline disabled:opacity-50"
                        >
                          Günü Yayınla
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {tarihListe.map((t) => (
                          <div key={t.id} className="bg-purple-50 border border-purple-200 rounded-lg px-2 py-1.5 min-w-[160px]">
                            <p className="text-xs font-semibold text-navy leading-tight">
                              {t.tur === 'soru_cozumu' ? 'Soru Çözümü' : ogrenciAdi(t.veri.ogrenci_id)}
                            </p>
                            <p className="text-[11px] text-gray-400 leading-tight">
                              {saatGoster(t.veri.baslangic_saat)}–{saatGoster(t.veri.bitis_saat)}
                            </p>
                            {ogretmenAdi(t.veri.ogretmen_profile_id) && (
                              <p className="text-[11px] text-gray-400 leading-tight">{ogretmenAdi(t.veri.ogretmen_profile_id)}</p>
                            )}
                            {hataMap[t.id] && <p className="text-[11px] text-red-600 mt-1">{hataMap[t.id]}</p>}
                            <div className="flex items-center gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => tekYayinla(t)}
                                disabled={gonderiliyorId === t.id || tumuGonderiliyor}
                                className="text-[11px] text-navy font-semibold hover:underline disabled:opacity-50"
                              >
                                {gonderiliyorId === t.id ? '...' : 'Yayınla'}
                              </button>
                              <button
                                type="button"
                                onClick={() => sil(t.id)}
                                className="text-[11px] text-gray-400 hover:underline"
                              >
                                Sil
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}
        </div>
      ))}
    </div>
  )
}

// ============================================================================
// GÜNLÜK PROGRAM LİSTESİ — artık burada TANIMLANMIYOR, kendi ayrı sayfası var
// (src/pages/GunlukProgram.jsx, /gunluk rotası) — paylaşılan bileşen olarak
// src/components/GunlukProgramListesi.jsx'e taşındı, aşağıdan import ediliyor.
// gunNumaraTarihten burada kalmaya devam ediyor çünkü Soru Çözümü seansları
// işlenirken (aşağıda, ~1500. satır civarı) bu sayfa içinde de kullanılıyor.
// ============================================================================
function gunNumaraTarihten(tarihStr) {
  if (!tarihStr) return null
  const g = new Date(tarihStr + 'T12:00:00').getDay()
  return g === 0 ? 7 : g
}

// Öğretmenin kendi programında aynı güne düşen sınıf dersi / bire bir tekil
// ders / soru çözümü satırları, ÖNCELİKLE saate göre sıralansın istendi —
// önceden tür bazında (önce tüm sınıf dersleri, sonra tüm soru çözümleri,
// en sonda tüm bire birler) art arda ekleniyordu, bu da saat 14.15'teki bir
// bire bir dersin saat 17.00'deki bir soru çözümünden SONRA görünmesi gibi
// kafa karıştırıcı bir sıraya yol açıyordu. Saatler eşitse (aynı saat
// diliminde birden fazla ders varsa) tür önceliğine göre sınıf dersi → bire
// bir → soru çözümü sırasıyla ikincil bir sıralama yapılır.
function dersTuruSirasi(d) {
  if (d.sinif_id) return 0 // sınıf dersi
  if (d._bireBir) return 1 // bire bir tekil ders
  return 2 // soru çözümü
}

// Soru Çözümü ve bire bir TEKİL dersler belirli bir TARİHE bağlıdır (sınıf
// dersleri gibi her hafta tekrar eden bir "gun" şablonu değildir). ÖNEMLİ
// HATA DÜZELTMESİ: bu iki sorgu önceden tarih filtresi olmadan öğretmenin
// TÜM GEÇMİŞ kayıtlarını çekiyordu — her kayıt sadece haftanın gününe göre
// (gunNumaraTarihten) bir sütuna yerleştirildiği için, ay/haftalar önce
// verilmiş (ve zaten "Geldi" işaretlenmiş) eski dersler bile o haftanın
// günü hangisiyse SONSUZA KADAR o sütunda "hayalet" satırlar olarak birikip
// gerçek/güncel derslerle karışıyordu (bir öğretmen, aslında hiç dersi
// olmayan bir öğrenciyi haftalarca sonra hâlâ programında görebiliyordu).
// Çözüm: sorguları SADECE İÇİNDE BULUNULAN HAFTAYA (Pazartesi–Pazar) göre
// sınırlıyoruz — Ders Programı zaten "bu haftaki programım" anlamına geliyor.
function haftaninPazartesiVePazari() {
  const bugun = new Date()
  const gunNo = bugun.getDay() === 0 ? 7 : bugun.getDay() // 1=Pzt...7=Paz
  const pazartesi = new Date(bugun)
  pazartesi.setDate(bugun.getDate() - (gunNo - 1))
  const haftaSonu = new Date(pazartesi)
  haftaSonu.setDate(pazartesi.getDate() + 6)
  // EK DÜZELTME: pencerenin bitişi SADECE takvimsel Pazar günü değil, en az
  // "bugünden itibaren 6 gün sonrası" olacak şekilde de garanti ediliyor.
  // Hafta sonuna (özellikle Pazar günü) yakın günlerde öğretmen YARIN için
  // yeni bir bire bir/soru çözümü dersi eklediğinde, "yarın" takvimsel olarak
  // zaten BİR SONRAKİ haftaya düştüğü için eski pencerede hiç görünmüyordu —
  // "yeni eklenen ders görünmüyor, eski görünüyor" bug'ının kaynağı buydu.
  const altiGunSonra = new Date(bugun)
  altiGunSonra.setDate(bugun.getDate() + 6)
  const pazar = haftaSonu > altiGunSonra ? haftaSonu : altiGunSonra
  const tarihStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { pazartesi: tarihStr(pazartesi), pazar: tarihStr(pazar) }
}


// Veli ("çocuğumun") ya da öğrenci ("benim") rolüyle giriş yapan kullanıcıya,
// sınıf ders programının YANINDA, çocuğun/kendisinin HAFTALIK BİRE BİR ders
// atamalarını (öğretmen + gün + saat) gösterir. ÖNCEDEN bu bilgi hiçbir yerde
// veliye/öğrenciye gösterilmiyordu — Bire Bir dersleri sadece Ekstre'de,
// ders GERÇEKLEŞİP faturalandıktan SONRA (geçmişe dönük, mali bir kayıt
// olarak) görünüyordu. Burası ise "bu hafta hangi gün/saat dersim var"
// sorusuna cevap veren, ileriye dönük bir program görünümü.
// ÖNEMLİ: bu okulda bire bir derslerin ÇOĞU "Hayır, sadece bu sefer" (tek
// seferlik) olarak giriliyor — yani sabit haftalık bir atama (bire_bir_atamalari)
// DEĞİL, belirli bir TARİHE bağlı tek kayıt (bire_bir_yoklama, atama_id boş)
// olarak kaydediliyor. İlk sürümde bu bölüm SADECE haftalık sabit atamalara
// bakıyordu — tek seferlik dersi olan (ki çoğunluk bu) öğrenciler/veliler
// hiçbir şey göremiyordu. Şimdi ikisini de ayrı ayrı gösteriyoruz.
// tekSeferlikDersler zaten tarihe (sonra saate) göre sıralı geldiği için, art
// arda gelen AYNI tarihli dersleri tek bir grupta topluyoruz — her ders
// satırında tarihi tekrar tekrar yazmak yerine, admin'in "Tüm Bire Bir Dersler
// — Arşiv" tablosundaki gibi tek bir gün başlığı altında gösterilsin diye.
function gunGrupla(dersler) {
  const gruplar = []
  let sonTarih = null
  for (const d of dersler) {
    if (d.tarih !== sonTarih) {
      gruplar.push({ tarih: d.tarih, dersler: [] })
      sonTarih = d.tarih
    }
    gruplar[gruplar.length - 1].dersler.push(d)
  }
  return gruplar
}

function BireBirDerslerimBolumu({ haftalikDersler, tekSeferlikDersler, birdenFazlaCocukMu }) {
  const hicBirSeyYok = (!haftalikDersler || haftalikDersler.length === 0) && (!tekSeferlikDersler || tekSeferlikDersler.length === 0)
  if (hicBirSeyYok) return null
  const gunlereGore = GUNLER.map((_, gun) => (haftalikDersler || []).filter((d) => d.gun === gun)).slice(1)
  const tekSeferlikGunlereGore = tekSeferlikDersler ? gunGrupla(tekSeferlikDersler) : []

  return (
    <div className="space-y-4 mb-6">
      {haftalikDersler && haftalikDersler.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-navy text-white font-semibold">
            {birdenFazlaCocukMu ? 'Bire Bir Dersleri (Her Hafta Tekrarlanan)' : 'Bire Bir Derslerim (Her Hafta Tekrarlanan)'}
          </div>
          <div className="divide-y divide-gray-50">
            {gunlereGore.map((gunDersleri, i) =>
              gunDersleri.length === 0 ? null : (
                <div key={i} className="px-4 py-3">
                  <p className="text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">{GUNLER[i + 1]}</p>
                  <div className="space-y-1.5">
                    {gunDersleri.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-start justify-between gap-2 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2"
                      >
                        <div>
                          <p className="font-medium text-navy text-sm">
                            {d.ogretmen_adi}
                            {d.ogretmen_brans && <span className="text-gray-400 font-normal"> — {d.ogretmen_brans}</span>}
                          </p>
                          {birdenFazlaCocukMu && <p className="text-xs text-gray-400">{d.ogrenci_adi}</p>}
                        </div>
                        <p className="text-sm font-bold text-navy whitespace-nowrap shrink-0">
                          {saatGoster(d.baslangic_saat)}–{saatGoster(d.bitis_saat)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {tekSeferlikDersler && tekSeferlikDersler.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-navy text-white font-semibold">
            {birdenFazlaCocukMu ? 'Yaklaşan Bire Bir Dersleri (Tekil)' : 'Yaklaşan Bire Bir Derslerim (Tekil)'}
          </div>
          {tekSeferlikGunlereGore.map((grup) => {
            const bugunMu = grup.tarih === yerelBugunTarihi()
            return (
              <div key={grup.tarih}>
                <div className="px-4 py-2.5 bg-slate-100 border-b-2 border-navy flex items-center gap-2">
                  <span className="text-base font-extrabold text-navy">
                    {new Date(grup.tarih + 'T12:00:00').toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
                  </span>
                  {bugunMu && (
                    <span className="text-[10px] font-bold bg-orange text-white px-2 py-0.5 rounded-full">Bugün</span>
                  )}
                </div>
                <div className="divide-y divide-gray-50">
                  {grup.dersler.map((d) => (
                    // Ad/branş kesilmesin diye truncate KULLANMIYORUZ — gerekirse
                    // alt satıra sarabilir. Ama saat HER ZAMAN satırın sağ üstünde,
                    // ilk satırda sabit kalsın diye "items-start" + saat için
                    // "shrink-0 whitespace-nowrap" kullanılıyor — isim ister tek
                    // satıra sığsın ister sarsın, saatin yeri hiç değişmiyor.
                    <div key={d.id} className="px-4 py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium text-gray-800 text-sm">
                          {d.ogretmen_adi}
                          {d.ogretmen_brans ? ` — ${d.ogretmen_brans}` : ''}
                        </p>
                        <p className="text-base font-bold text-navy whitespace-nowrap shrink-0">
                          {d.baslangic_saat ? `${saatGoster(d.baslangic_saat)}${d.bitis_saat ? '–' + saatGoster(d.bitis_saat) : ''}` : 'Saat belirtilmemiş'}
                        </p>
                      </div>
                      {birdenFazlaCocukMu && <p className="text-xs text-gray-400 mt-0.5">{d.ogrenci_adi}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Yönetici için "Bire Bir Öğrenciler" sekmesinin TABLO görünümü — kullanıcı
// isteğiyle eklendi: liste görünümünün ("BireBirDerslerimBolumu" yukarıda)
// yanına, satırda öğrenci sütunda gün (seçili haftanın gerçek tarihleriyle)
// olan klasik bir zaman çizelgesi tablosu. "satirlar" DersProgrami()
// içindeki bireBirTabloSatirlari useMemo'sundan gelir: her satır
// {ogrenciId, ad, gunler: [[ders,ders,...] x7]} şeklinde — gunler[0] =
// Pazartesi ... gunler[6] = Pazar, her biri o gün o öğrencinin (haftalık
// tekrarlanan + o haftaki tekil) derslerinin listesi.
function BireBirOgrencilerTablosu({ satirlar, gunTarihleri }) {
  if (!satirlar || satirlar.length === 0) return null
  return (
    <div
      className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto overscroll-x-contain"
      style={{ touchAction: 'pan-x pan-y' }}
    >
      <table className="border-collapse text-xs w-full min-w-[760px]">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2 text-left font-semibold text-gray-600 border-b border-gray-100 whitespace-nowrap">
              Öğrenci
            </th>
            {GUNLER.slice(1).map((gunAdi, i) => (
              <th
                key={gunAdi}
                className="px-2 py-2 text-center font-semibold text-gray-600 border-b border-l border-gray-100 whitespace-nowrap min-w-[110px]"
              >
                <div>{gunAdi}</div>
                <div className="text-[10px] font-normal text-gray-400">
                  {new Date(gunTarihleri[i] + 'T12:00:00').toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' })}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {satirlar.map((satir, i) => (
            <tr key={satir.ogrenciId} className={i % 2 ? 'bg-gray-50/60' : ''}>
              <td className="sticky left-0 z-10 bg-white px-3 py-1.5 font-semibold text-gray-700 border-t border-gray-100 whitespace-nowrap">
                {satir.ad}
              </td>
              {satir.gunler.map((dersler, gunIdx) => (
                <td key={gunIdx} className="px-1.5 py-1.5 border-t border-l border-gray-100 align-top">
                  {dersler.length === 0 ? (
                    <div className="h-full min-h-[28px]" />
                  ) : (
                    <div className="space-y-1">
                      {dersler.map((d) => (
                        <div
                          key={d.id}
                          className="rounded-lg px-2 py-1 border-l-4 leading-tight"
                          style={{ backgroundColor: '#fed7aa', color: '#431407', borderLeftColor: '#c2410c' }}
                        >
                          <p className="font-semibold whitespace-nowrap">
                            {saatGoster(d.baslangic)}–{saatGoster(d.bitis)}
                          </p>
                          <p className="text-[11px] whitespace-nowrap">
                            {d.ogretmen_adi || '—'}
                            {d.ogretmen_brans && <span className="opacity-70"> ({d.ogretmen_brans})</span>}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DersProgrami() {
  const { profile } = useAuth()
  const isYonetici = profile?.rol === 'yonetici'
  const isVeliYaDaOgrenci = profile?.rol === 'veli' || profile?.rol === 'ogrenci'

  const [program, setProgram] = useState([])
  // Ders Programı'nın HER YERİNDE (Tablo/Liste/çakışma kontrolü/formlar)
  // kullanılan "program" state'i her zaman sadece AKTİF (silinmemiş) dersleri
  // içerir — bu, mevcut davranışı bozmamak için bilerek böyle tutuluyor.
  // "programTum" ise pasif (silinmiş) dersler dahil TÜM satırları tutar —
  // TEK kullanım amacı, aşağıdaki musaitlikIcinProgram'ın Günlük Müsaitlik
  // tablosunda GEÇMİŞ bir tarihe dönüldüğünde "o gün bu ders gerçekten
  // oradaydı" diye yeniden gösterebilmesi (bkz. sil() içindeki açıklama).
  const [programTum, setProgramTum] = useState([])
  const [siniflar, setSiniflar] = useState([])
  const [ogretmenler, setOgretmenler] = useState([])
  // "ogretmenler" (TÜM öğretmenler, pasif dahil) burada BİLEREK olduğu gibi
  // bırakıldı -- çakışma mesajları, Taslaklarım/Günlük/Haftalık görünümlerindeki
  // isim gösterimi gibi birçok yer hâlâ pasif öğretmenlerin adını doğru
  // çözebilmeli. Sadece YENİ atama yapılan yerler (Müsaitlik Tablosu'ndaki
  // hızlı ekle ızgarası ve Ders Ekleme Formu'nun öğretmen seçimi) için ayrı,
  // filtrelenmiş bir liste kullanılıyor.
  const aktifOgretmenler = useMemo(() => ogretmenler.filter((o) => o.aktif !== false), [ogretmenler])
  const [bireBirAtamalar, setBireBirAtamalar] = useState([])
  const [bireBirYoklamalar, setBireBirYoklamalar] = useState([])
  const [ogrenciler, setOgrenciler] = useState([])
  const [bireBirDerslerim, setBireBirDerslerim] = useState([])
  const [tekSeferlikDerslerim, setTekSeferlikDerslerim] = useState([])
  const [birdenFazlaCocukMu, setBirdenFazlaCocukMu] = useState(false)
  // Öğrencinin hangi sınıf(lar)a kayıtlı olduğu — Müsaitlik tablosundaki Hızlı
  // Ekle ile bir öğrenciye bire bir ders eklenirken, o öğrencinin kendi sınıf
  // dersiyle çakışıp çakışmadığını (uyarı olarak) gösterebilmek için (bkz.
  // MusaitlikTablosu.jsx'teki ogrenciSinifDersiUyarisiBul — BireBir.jsx'te bu
  // prop zaten geçiliyordu, burada unutulmuştu, bu yüzden bu sayfadan Hızlı
  // Ekle ile eklenirken uyarı hiç çıkmıyordu).
  const [sinifOgrencileri, setSinifOgrencileri] = useState([])
  // Birden fazla çocuğu olan veli için: "Ders Programı" (sınıf programı)
  // sekmesinde her dersin HANGİ çocuğuna ait olduğunu küçük bir etiketle
  // gösterebilmek amacıyla sinif_id -> [çocuk adı, ...] eşlemesi. Sadece
  // veli/öğrenci + birden fazla çocuk durumunda doldurulur (bkz. veriyiYenile).
  const [sinifIdCocukAdlari, setSinifIdCocukAdlari] = useState(new Map())
  // sinifIdCocukAdlari'nin id sürümü — sinif_id -> [ogrenci_id, ...]. Kullanıcı
  // isteğiyle eklendi: birden fazla çocuğu olan veli artık "Ders Programı" ve
  // "Bire Bir" sekmelerinin İKİSİNDE de yukarıdan TEK bir çocuk seçiyor (bkz.
  // seciliCocukId), programın hepsi karışık görünmüyor. Bu Map, seçilen çocuğun
  // ogrenci_id'sine göre kendiProgram'ı sinif_id üzerinden filtrelemek için.
  const [sinifIdCocukIdleri, setSinifIdCocukIdleri] = useState(new Map())
  // Veli/öğrencinin çocuk/kendi listesi ({id, ad_soyad}) — yukarıdaki seçim
  // kutusunu doldurmak için. Tek çocuk varsa seçim kutusu hiç gösterilmiyor
  // (otomatik seçiliyor), birden fazlaysa ilk yüklemede BOŞ bırakılıyor —
  // Muhasebe.jsx'teki "Çocuğunuzu Seçin" düzeltmesiyle AYNI kural: veli
  // yanlışlıkla ilk çocuğun programına bakıp onu doğru sanmasın diye.
  const [cocuklarim, setCocuklarim] = useState([])
  const [seciliCocukId, setSeciliCocukId] = useState('')
  const [taslaklar, setTaslaklar] = useState([])
  const [loading, setLoading] = useState(true)
  const [gorunum, setGorunum] = useState('tablo')
  // Öğrenci/veli/öğretmen haftalık programa girdiğinde, o günün Pazartesi mi
  // Pazar mı olduğuna bakmaksızın hep en baştan (Pazartesi) görmek yerine,
  // sayfa açılır açılmaz BUGÜNÜN gününe otomatik kaysın istendi — Tablo
  // görünümünde yatay, Liste görünümünde dikey kaydırarak diğer günlere
  // ulaşılabilsin. Her gün bloğuna (Tablo'da <th>, Liste'de kart) bu ref
  // üzerinden erişip gorunum değiştiğinde/veri ilk geldiğinde bir kez kaydırıyoruz.
  const gunRefleri = useRef({})
  const sonKaydirilanGorunum = useRef(null)
  // Veli/öğrenci için: "Bire Bir" ve "Ders Programı" bölümleri alt alta uzun
  // uzun sıralanmak yerine, sekme (tab) ile geçilerek gösterilir — tıklayınca
  // Bire Bir'e, tıklayınca Ders Programı'na geçer. Sadece veli/öğrenci
  // rolünde anlamlı; yönetici/öğretmen için ikisi zaten ayrı gösteriliyor.
  const [veliSekme, setVeliSekme] = useState('program') // 'birebir' | 'program'
  // Müsaitlik tablosunda boş bir hücreye tıklanınca buraya { ogretmenId, gun,
  // baslangic, bitis } yazılır; DersEkleForm bunu izleyip kendini otomatik doldurur.
  const [doldurBilgisi, setDoldurBilgisi] = useState(null)
  // Müsaitlik tablosunun üstündeki ◀/▶ ok ya da tarih kutusuyla seçilen tarih
  // — aşağıdaki DersEkleForm'daki "Günler" seçimini bununla otomatik senkron
  // tutmak için (kullanıcı isteğiyle eklendi, bkz. MusaitlikTablosu.jsx'teki
  // onTarihDegisti).
  const [musaitlikTarihi, setMusaitlikTarihi] = useState(null)
  // Yönetici için: "Ders Ekleme Aracı" (Müsaitlik + Ekle formu + Taslaklar) ile
  // "Günlük Program Listesi" (salt-okunur, o gün dersi olanları gösteren)
  // görünümü arasında geçiş. NOT: bu özellik bir ara ayrı bir sayfaya
  // (savasakcaportal.com/gunluk) taşınmıştı, ama kullanıcı vazgeçip eski
  // sekme haline dönmeyi istedi — GunlukProgramListesi bileşeni (artık ayrı
  // dosyada, src/components/GunlukProgramListesi.jsx) burada AYNI ŞEKİLDE
  // sekme olarak render ediliyor.
  const [yonetimGorunum, setYonetimGorunum] = useState('ekle')
  // "Bire Bir Öğrenciler" sekmesindeki filtreler — kullanıcı isteğiyle
  // eklendi: yönetici artık TEK bir öğrenci seçip (ör. "Yiğit Atiği"),
  // SADECE seçtiği haftanın Pazartesi-Pazar arasındaki bire bir derslerini
  // görebiliyor. Önceden filtre yoktu — herkes birden ve "bugünden itibaren"
  // açık uçlu bir liste gösteriliyordu. seciliBireBirOgrenciId boşsa (''),
  // "Tüm bire bir öğrencileri" gösterilir (eski davranışla uyumlu).
  // bireBirHaftaOfseti: 0 = içinde bulunulan hafta, -1 = önceki hafta,
  // 1 = sonraki hafta, vs. (◀/▶ ile değişir).
  const [seciliBireBirOgrenciId, setSeciliBireBirOgrenciId] = useState('')
  const [bireBirHaftaOfseti, setBireBirHaftaOfseti] = useState(0)
  // "Liste" (BireBirDerslerimBolumu ile aynı, gün gün kart görünümü) ile
  // "Tablo" (öğrenci satır, gün sütun — bkz. bireBirTabloSatirlari) arasında
  // geçiş — kullanıcı isteğiyle eklendi.
  const [bireBirGorunum, setBireBirGorunum] = useState('liste')
  // Tıklanan hücreyi tablo üzerinde koyu işaretlemek için — ders eklenene/
  // taslağa kaydedilene kadar kullanıcı "hangi saate ekliyordum" diye
  // unutmasın diye. dersEklendiVeyaTaslaklandi() içinde temizlenir.
  const [seciliHucre, setSeciliHucre] = useState(null)
  // Tablodaki "Düzenle" ile seçilen, formda güncellenmekte olan ders saati.
  const [duzenlenenDers, setDuzenlenenDers] = useState(null)
  // Taslak Modu — açıkken (VE bir plan adı girilmişse), hem Müsaitlik
  // Tablosu'ndaki "Hızlı Ekle" popup'ı hem aşağıdaki "Yeni Ders Saati Ekle"
  // formu, dersi CANLI programa değil, isimlendirilmiş bu plana (taslaklar
  // tablosunda plan_adi ile) ekler. Birden fazla isimli plan oluşturulabilir —
  // her biri "Taslaklarım"da kendi başlığı altında toplanır ve topluca
  // yayınlanabilir. Bu anahtar Bire Bir sayfasıyla PAYLAŞILIYOR (bkz.
  // lib/taslakModu.js) — burada açıp bir plan adı yazınca, Bire Bir sayfasına
  // geçtiğinizde de aynı anahtar/plan adı açık gelir, tekrar yazmanıza gerek
  // kalmaz. Not: Hızlı Ekle ile eklenen bire bir / soru çözümü taslakları bu
  // sayfada değil, Bire Bir sayfasının Taslaklarım'ında yönetilir.
  const { taslakModuAcik, setTaslakModuAcik, aktifPlanAdi, setAktifPlanAdi } = useTaslakModu()
  // Plan adı kutusunun önerileri — Muhasebe.jsx'teki "Öğrenci Seç" kutusuyla
  // AYNI mantık: tarayıcının native datalist/autofill'ine güvenmek yerine
  // (silinen planları da hatırlamaya devam ediyordu), tamamen kendi
  // yönettiğimiz bir açılır liste — kutu odaklanınca açılır, yazınca filtrelenir,
  // her zaman güncel taslaklar state'inden türer.
  const [planOneriAcik, setPlanOneriAcik] = useState(false)
  const ilkYuklemeTamamRef = useRef(false)
  // Öğretmen için: yöneticinin kendisine atadığı "Soru Çözümü" seansları —
  // öğrenciye/veliye HİÇ gösterilmez, sadece atanan öğretmen kendi Ders
  // Programı sayfasında görsün diye. bire_bir_yoklama'dan, ogrenci_id boş
  // olan tur='soru_cozumu' satırları çekilir.
  const [soruCozumuSeanslarim, setSoruCozumuSeanslarim] = useState([])
  // Öğretmenin kendi TEKİL bire bir dersleri (haftalık atamaya bağlı olmayan,
  // tur='ders' kayıtlar) — Soru Çözümü ile aynı şekilde Ders Programı'na
  // karışık gösteriliyor, ama bunlarda ayrıca Geldi/Gelmedi (yoklama) alınabiliyor.
  const [bireBirTekilSeanslarim, setBireBirTekilSeanslarim] = useState([])
  // Öğretmenin, sınıf derslerinden HANGİLERİNİN yoklaması zaten alınmış
  // olduğunu tutar — "Yoklama / Konu İşle" butonunun yanında "Alındı" rozeti
  // göstermek için kullanılıyor. "ders_programi" haftalık tekrar eden bir
  // şablon olduğu için (belirli bir tarihe değil güne bağlı), aşağıdaki
  // "Pazartesi" gibi bölümler HER ZAMAN "bu haftanın Pazartesi'si"ni temsil
  // ediyor (bkz. buHaftaGunTarihi) — bugünden önce olsa da olmasa da. ÖNEMLİ
  // HATA DÜZELTMESİ: bu Set ÖNCEDEN sadece "ders_programi_id" ile
  // anahtarlanıyordu — sorgu penceresi (bu haftanın Pazartesi'sinden, en az
  // bugünden +6 gün sonrasına kadar) AYNI haftalık slotun HEM bu haftaki
  // (zaten geçmiş, yoklaması alınmış) HEM gelecek haftaki (henüz gelmemiş)
  // örneğini kapsayabildiği için, id tek başına ikisini ayırt edemiyordu —
  // geçmiş Pazartesi'nin yoklaması alınınca, henüz gelmemiş GELECEK
  // Pazartesi de yanlışlıkla "Alındı" görünüyordu. Artık "id|tarih"
  // anahtarıyla tutuluyor, rozet kontrolü de o dersin GERÇEKTEN temsil
  // ettiği (bu haftanın) tarihine (buHaftaGunTarihi) göre yapılıyor.
  const [buHaftaYoklamaAlinanlar, setBuHaftaYoklamaAlinanlar] = useState(new Set())
  // Öğretmen kendi ders programındaki bir derse tıklayınca (Tablo/Liste
  // görünümünde "Yoklama / Konu" butonu) burada o dersin ders_programi
  // satırı tutulur, popup o satır doluyken açık kalır (bkz. YoklamaKonuModal).
  const [yoklamaModalDers, setYoklamaModalDers] = useState(null)

  function veriyiYenile() {
    if (!ilkYuklemeTamamRef.current) setLoading(true)
    Promise.all([
      // NOT: burada artık aktif=true filtresi YOK — pasif (silinmiş) satırlar
      // da çekiliyor. Filtreleme aşağıda, JS tarafında yapılıyor: "program"
      // state'i (mevcut TÜM kullanım yerleri) sadece aktif olanları alır,
      // "programTum" ise hepsini tutar (bkz. musaitlikIcinProgram — Günlük
      // Müsaitlik'te geçmiş bir tarihe dönülünce "o gün bu ders oradaydı"
      // diye gösterebilmek için).
      // ÖNEMLİ HATA DÜZELTMESİ (2026-09-20): Bu sorgu daha önce TEK istekte
      // çekiliyordu ve 1000 satırın altında kalmak için sadece "son 7 gün
      // içindeki pasif satırlar" filtresine güveniyordu — ama aynı gün
      // içinde birden fazla taslak yayınlanınca (her biri ~170 pasif satır
      // bırakıyor) bu filtre bile yetmeyip sorgu YİNE 1000'de sessizce
      // kesildi (Pazar programının tamamen kaybolması, Cumartesi geç
      // saatlerin gelip gitmesi buradan kaynaklandı — veri hiç silinmedi,
      // sorgu hepsini getirmiyordu). Artık tumDersProgramiSatirlariniGetir()
      // ile SAYFALAYARAK (1000'er 1000'er, hepsi bitene kadar) çekiliyor —
      // kaç satır birikirse birikisin artık hiçbiri sessizce atlanmıyor.
      // NOT (2026-11): isYonetici true iken `tamGecmis` parametresi ile
      // 7-günlük pasif_tarihi kesme filtresi de kaldırılıyor — bkz.
      // tumDersProgramiSatirlariniGetir'in başındaki "ASIL ÇÖZÜM" notu.
      // Sadece yönetici (Günlük Müsaitlik'i kullanan tek rol) bu tam/
      // filtresiz geçmişi çekiyor, öğretmen/veli/öğrenci eski güvenli
      // (zaman aşımına karşı korumalı) filtreyle devam ediyor.
      tumDersProgramiSatirlariniGetir(isYonetici),
      isYonetici ? supabase.from('siniflar').select('*').order('ad') : Promise.resolve({ data: [] }),
      isYonetici ? supabase.from('profiles').select('*').eq('rol', 'ogretmen').order('ad_soyad') : Promise.resolve({ data: [] }),
      // Günlük Müsaitlik tablosunda sınıf derslerinin yanında bire bir dersleri de
      // gösterebilmek için (öğretmen tam olarak boş mu, doluysa neyle dolu).
      isYonetici ? supabase.from('bire_bir_atamalari').select('*, ogrenciler(ad_soyad)') : Promise.resolve({ data: [] }),
      // ÖNEMLİ HATA DÜZELTMESİ: az yukarıdaki ders_programi sorgusunda
      // yaşanan AYNI 1000-satır-sessiz-kesilme hatası bu tabloda da mümkündü
      // (bire_bir_yoklama, her bire bir/soru çözümü yoklamasında büyüyen bir
      // günlük tablosu) — tumSatirlariGetir ile sayfalanarak düzeltildi.
      isYonetici ? tumSatirlariGetir(() => supabase.from('bire_bir_yoklama').select('*')) : Promise.resolve({ data: [] }),
      isYonetici ? supabase.from('ogrenciler').select('id, ad_soyad') : Promise.resolve({ data: [] }),
      // Öğrencinin hangi sınıf(lar)a kayıtlı olduğu — bkz. yukarıdaki
      // sinifOgrencileri state açıklaması. ÖNCEDEN sadece yönetici için
      // çekiliyordu; artık veli/öğrenci için de çekiliyor çünkü iki (veya
      // daha fazla) çocuğu olan bir velinin "Ders Programı" sekmesinde hangi
      // dersin hangi çocuğuna ait olduğunu etiketleyebilmek için gerekiyor
      // (bkz. aşağıdaki sinifIdCocukAdlari). RLS zaten bu tabloda satırları
      // kısıtlıyor (yönetici/öğretmen: hepsi, veli/öğrenci: sadece kendi
      // çocuğu/çocukları) — bu yüzden veli/öğrenci için ayrıca güvenlik
      // riski yok, sadece istemci tarafında da AYNI kanıtlanmış yöntemle
      // (id eşleşmesi) süzülüyor.
      supabase.from('sinif_ogrenciler').select('ogrenci_id, sinif_id'),
      // Veli/öğrenci için: kendi çocuğu/kendisi hangi öğrenci kaydına bağlı —
      // bire bir atamalarını bu öğrenci id'si üzerinden çekeceğiz. Muhasebe.jsx
      // ile AYNI, kanıtlanmış yöntem: filtreyi sunucu tarafında ".or()" ile
      // değil, tüm kaydı çekip İSTEMCİ TARAFINDA veli_profile_id/ogrenci_profile_id
      // eşleşmesine göre süzerek yapıyoruz (RLS zaten satırları kısıtlıyor).
      isVeliYaDaOgrenci
        ? supabase.from('ogrenciler').select('id, ad_soyad, veli_profile_id, ogrenci_profile_id')
        : Promise.resolve({ data: [] }),
      // ÖNCEDEN sadece tur='sinif' çekiliyordu — ama bu sayfadaki Hızlı Ekle
      // popup'ı (Taslak Modu açıkken) bire bir / soru çözümü taslakları da
      // oluşturabiliyor (bkz. MusaitlikTablosu.jsx), ve Günlük Müsaitlik
      // tablosunun bunları da "dolu (taslak)" olarak gösterebilmesi için TÜM
      // türler burada tutulmalı. "Taslaklarım" listesi (TaslaklarimDersProgrami)
      // yine de sadece 'sinif' olanları gösterir — aşağıda ayrıca filtrelenir.
      // Aynı 1000 satır riski taslaklar için de geçerli (bkz. yukarıdaki
      // bire_bir_yoklama notu) — tumSatirlariGetir ile sayfalanarak çekiliyor.
      isYonetici
        ? tumSatirlariGetir(() => supabase.from('taslaklar').select('*').order('created_at'))
        : Promise.resolve({ data: [] }),
    ]).then(([p, s, og, ba, by, o, so, kendiCocuklarSonuc, t]) => {
      setTaslaklar(t.data || [])
      setSinifOgrencileri(so.data || [])
      const dersleriGenislet = (p.data || []).map((d) => ({
        ...d,
        sinif_adi: d.siniflar?.ad,
        ogretmen_adi: d.profiles?.ad_soyad,
        ogretmen_brans: d.profiles?.brans,
      }))
      setProgramTum(dersleriGenislet)
      setProgram(dersleriGenislet.filter((d) => d.aktif !== false))
      setSiniflar(s.data || [])
      setOgretmenler(og.data || [])
      setBireBirAtamalar(
        (ba.data || []).map((a) => ({ ...a, ogrenci_adi: a.ogrenciler?.ad_soyad }))
      )
      setBireBirYoklamalar(by.data || [])
      setOgrenciler(o.data || [])

      if (kendiCocuklarSonuc.error) console.error('Kendi çocuk sorgusu hatası:', kendiCocuklarSonuc.error.message)
      const cocukListesi = (kendiCocuklarSonuc.data || []).filter(
        (c) => c.veli_profile_id === profile.id || c.ogrenci_profile_id === profile.id
      )
      const cocukIdleri = cocukListesi.map((c) => c.id)
      if (isVeliYaDaOgrenci && cocukIdleri.length > 0) {
        setBirdenFazlaCocukMu(cocukIdleri.length > 1)
        const cocukAdMap = new Map(cocukListesi.map((c) => [c.id, c.ad_soyad]))
        // sinif_id -> [çocuk adı, ...] eşlemesi — "Ders Programı" sekmesinde
        // birden fazla çocuğu olan veliye hangi sınıf dersinin hangi
        // çocuğuna ait olduğunu göstermek için. "so" (sinif_ogrencileri)
        // zaten RLS tarafından sadece kendi çocuklarının kayıtlarına
        // kısıtlanmış geliyor — burada da AYNI kanıtlanmış yöntemle
        // (id eşleşmesi) istemci tarafında ayrıca süzülüyor.
        const yeniSinifIdCocukAdlari = new Map()
        const yeniSinifIdCocukIdleri = new Map()
        for (const kayit of so.data || []) {
          if (!cocukIdleri.includes(kayit.ogrenci_id)) continue
          const ad = cocukAdMap.get(kayit.ogrenci_id)
          if (!ad) continue
          const mevcut = yeniSinifIdCocukAdlari.get(kayit.sinif_id) || []
          if (!mevcut.includes(ad)) mevcut.push(ad)
          yeniSinifIdCocukAdlari.set(kayit.sinif_id, mevcut)
          const mevcutId = yeniSinifIdCocukIdleri.get(kayit.sinif_id) || []
          if (!mevcutId.includes(kayit.ogrenci_id)) mevcutId.push(kayit.ogrenci_id)
          yeniSinifIdCocukIdleri.set(kayit.sinif_id, mevcutId)
        }
        setSinifIdCocukAdlari(yeniSinifIdCocukAdlari)
        setSinifIdCocukIdleri(yeniSinifIdCocukIdleri)
        setCocuklarim(cocukListesi)
        // Sadece İLK yüklemede varsayılan uygula (tek çocuksa otomatik seç,
        // birden fazlaysa boş bırak) — sonraki veriyiYenile çağrılarında
        // (ör. bir işlem sonrası) kullanıcının az önce seçtiği çocuğu ezip
        // sıfırlamasın diye ilkYuklemeTamamRef kontrolü kullanılıyor.
        if (!ilkYuklemeTamamRef.current) {
          setSeciliCocukId(cocukIdleri.length === 1 ? cocukIdleri[0] : '')
        }
        Promise.all([
          supabase
            .from('bire_bir_atamalari')
            .select('*, profiles:ogretmen_profile_id(ad_soyad, brans)')
            .in('ogrenci_id', cocukIdleri)
            .eq('aktif', true),
          // ÖNEMLİ: bu okulda bire bir derslerin ÇOĞU "tek seferlik" olarak
          // (atama_id BOŞ, belirli bir tarihe bağlı) bire_bir_yoklama tablosuna
          // giriliyor — sadece yukarıdaki sabit haftalık atamalara bakmak
          // yetmiyordu. Bugünden itibaren (geçmiş dersler zaten Ekstre'de
          // görünüyor) yaklaşan tek seferlik dersleri de ayrıca çekiyoruz.
          supabase
            .from('bire_bir_yoklama')
            .select('*, profiles:ogretmen_profile_id(ad_soyad, brans)')
            .in('ogrenci_id', cocukIdleri)
            .is('atama_id', null)
            .gte('tarih', yerelBugunTarihi())
            // Sadece tarihe göre sıralamak yetmiyor — aynı gün içindeki dersler
            // saat sırasına göre değil, veritabanının döndürdüğü rastgele sırayla
            // geliyordu (ör. 14:55'lik ders 12:00'lik dersten önce görünüyordu).
            // Saati de ikinci sıralama ölçütü olarak eklemek gerekiyor.
            .order('tarih')
            .order('baslangic_saat'),
        ]).then(([atamaSonuc, yoklamaSonuc]) => {
          if (atamaSonuc.error) console.error('Bire bir atamaları sorgusu hatası:', atamaSonuc.error.message)
          if (yoklamaSonuc.error) console.error('Tek seferlik bire bir sorgusu hatası:', yoklamaSonuc.error.message)
          setBireBirDerslerim(
            (atamaSonuc.data || []).map((a) => ({
              ...a,
              ogretmen_adi: a.profiles?.ad_soyad,
              ogretmen_brans: a.profiles?.brans,
              ogrenci_adi: cocukAdMap.get(a.ogrenci_id),
            }))
          )
          setTekSeferlikDerslerim(
            (yoklamaSonuc.data || [])
              .map((a) => ({
                ...a,
                ogretmen_adi: a.profiles?.ad_soyad,
                ogretmen_brans: a.profiles?.brans,
                ogrenci_adi: cocukAdMap.get(a.ogrenci_id),
              }))
              // Sunucudan gelen sıralamaya güvenmek yerine burada da garanti
              // altına alıyoruz: önce tarih, sonra saat.
              .sort(
                (x, y) =>
                  (x.tarih || '').localeCompare(y.tarih || '') ||
                  (x.baslangic_saat || '').localeCompare(y.baslangic_saat || '')
              )
          )
          ilkYuklemeTamamRef.current = true
          setLoading(false)
        })
      } else if (profile?.rol === 'ogretmen') {
        // Öğretmen için: yöneticinin kendisine atadığı "Soru Çözümü" seansları —
        // veliye/öğrenciye asla gösterilmez (bkz. yukarıdaki not), sadece
        // atanan öğretmen kendi Ders Programı sayfasında görür. AYNI ZAMANDA
        // kendi TEKİL bire bir derslerini de (atama_id boş, tur='ders') çekiyoruz
        // — öğretmen artık bunları da Ders Programı'nda görüp buradan Geldi/Gelmedi
        // işaretleyebilsin diye (önceden sadece Bire Bir Derslerim sayfasında
        // yönetiliyordu). Haftalık atamalar (atama_id dolu) burada YOK — onların
        // "ilk yoklama kaydını oluşturma" akışı Bire Bir Derslerim sayfasındaki
        // "Yoklama Al" bölümünde kalmaya devam ediyor, o özel akışı burada
        // tekrarlamıyoruz.
        //
        // ÖNEMLİ HATA DÜZELTMESİ (bkz. haftaninPazartesiVePazari yorumu): bu iki
        // sorgu ÖNCEDEN tarih filtresi olmadan öğretmenin TÜM geçmiş soru çözümü/
        // tekil bire bir kayıtlarını çekiyordu — sonuçta haftalar/aylar önce
        // verilmiş dersler bile, sadece haftanın hangi gününe denk geldiklerine
        // göre (gunNumaraTarihten) o gün sütununda SONSUZA KADAR "hayalet"
        // satırlar olarak birikiyor, gerçek/güncel programla karışıyordu. Bunun
        // düzeltmesi olarak önce "SADECE İÇİNDE BULUNULAN HAFTAYA (Pazartesi–
        // Pazar)" bağlandı — AMA bu da yeni bir soruna yol açtı: hafta içinde
        // BUGÜNDEN ÖNCEki günlere (ör. bugün Pazarsa, o haftanın Pazartesi/
        // Çarşambası) ait, tek seferlik ve zaten tamamlanmış ("geldi" işaretli)
        // dersler de haftanın sonuna kadar ekranda kalmaya devam ediyor, bu da
        // öğretmene "hâlâ bu günlerde dersim var" izlenimi veriyordu (öğretmenin
        // aslında o gün(ler)de artık düzenli bir dersi olmadığı halde, geçmiş
        // tek seferlik bir ders yüzünden hâlâ o günün sütununda bir şey görmesi).
        // ÇÖZÜM: bu iki sorgu artık haftanın Pazartesi'sinden değil, doğrudan
        // BUGÜNDEN başlıyor (bitiş sınırı aynı kalıyor) — böylece sadece bugün
        // ve ondan sonraki (yaklaşan) tek seferlik dersler görünür, geçmişte
        // kalmış ve zaten işlenmiş günler artık ekranda birikmiyor.
        (() => {
          const { pazartesi, pazar } = haftaninPazartesiVePazari()
          const bugun = yerelBugunTarihi()
          return Promise.all([
            supabase
              .from('bire_bir_yoklama')
              .select('*')
              .eq('ogretmen_profile_id', profile.id)
              .eq('tur', 'soru_cozumu')
              .gte('tarih', bugun)
              .lte('tarih', pazar)
              .order('tarih')
              .order('baslangic_saat'),
            supabase
              .from('bire_bir_yoklama')
              .select('*, ogrenciler(ad_soyad)')
              .eq('ogretmen_profile_id', profile.id)
              .eq('tur', 'ders')
              .is('atama_id', null)
              .gte('tarih', bugun)
              .lte('tarih', pazar)
              .order('tarih')
              .order('baslangic_saat'),
            // Bu haftaki sınıf derslerinden hangilerinin yoklaması ZATEN
            // alınmış olduğunu bulmak için — "Alındı" rozeti göstermede
            // kullanılıyor.
            //
            // ÖNEMLİ PERFORMANS DÜZELTMESİ (30 Eylül 2026): burada önceden
            // "yoklama" tablosundan başlayıp ".eq('ders_programi.ogretmen_
            // profile_id', ...)" ile GÖMÜLÜ ders_programi'yi filtreliyorduk
            // (yorum bile "bkz. OgretmenEkstre.jsx'teki aynı desen" diyordu).
            // Az önce Öğretmen Ekstresi'nde bu DESENİN, filtreyi yoklama'nın
            // kendisine değil her satır için ayrı ayrı (LATERAL) kontrol
            // edilen gömülü tabloya uyguladığını, bunun da zaman zaman zaman
            // aşımına yol açtığını kanıtladık (Supabase Postgres kayıtları).
            // Bu sorgu bir HAFTAYLA sınırlı olduğu için daha küçük ölçekliydi
            // ama AYNI riski taşıyordu — kullanıcı "başka böyle bir hata var
            // mı" diye sorunca bulundu ve aynı kalıcı çözümle (önce KÜÇÜK,
            // doğrudan filtrelenmiş tarafı — bu öğretmenin ders_programi id'
            // lerini — çekip, yoklama'yı gömülü join yerine bu id listesiyle
            // filtrelemek) düzeltildi.
            (async () => {
              const { data: kendiDersProgrami, error: dpHata } = await supabase
                .from('ders_programi')
                .select('id')
                .eq('ogretmen_profile_id', profile.id)
              if (dpHata) return { data: null, error: dpHata }
              const idler = (kendiDersProgrami || []).map((d) => d.id)
              if (idler.length === 0) return { data: [], error: null }
              return supabase
                .from('yoklama')
                .select('ders_programi_id, tarih')
                .in('ders_programi_id', idler)
                .gte('tarih', pazartesi)
                .lte('tarih', pazar)
            })(),
          ])
        })().then(([soruRes, bbRes, yoklamaRes]) => {
          if (soruRes.error) console.error('Soru çözümü sorgusu hatası:', soruRes.error.message)
          if (bbRes.error) console.error('Bire bir (tekil) sorgusu hatası:', bbRes.error.message)
          if (yoklamaRes.error) console.error('Yoklama (bu hafta) sorgusu hatası:', yoklamaRes.error.message)
          setSoruCozumuSeanslarim(soruRes.data || [])
          setBireBirTekilSeanslarim(
            (bbRes.data || []).map((y) => ({ ...y, ogrenci_adi: y.ogrenciler?.ad_soyad }))
          )
          setBuHaftaYoklamaAlinanlar(
            new Set(
              (yoklamaRes.data || [])
                .filter((y) => y.ders_programi_id && y.tarih)
                .map((y) => `${y.ders_programi_id}|${y.tarih}`)
            )
          )
          ilkYuklemeTamamRef.current = true
          setLoading(false)
        })
      } else {
        ilkYuklemeTamamRef.current = true
        setLoading(false)
      }
    })
  }

  useEffect(() => {
    veriyiYenile()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ============================================================================
  // CANLI GÜNCELLEME (kullanıcı isteğiyle eklendi — Yoklama Al sayfasına
  // eklenen aynı özelliğin bu sayfaya genişletilmiş hali: "programa değiştiğim
  // an, yenileme yapmadan da görebilsinler"): bu sayfayı (Ders Programı,
  // Günlük Müsaitlik, Sınıf Bazlı Program, Bire Bir sekmeleri) açık tutan
  // HERKES — başka bir yönetici, ya da sadece görüntüleyen biri — artık bir
  // değişiklik olduğunda F5 gerekmeden anında güncel veriyi görür. Bütün alt
  // görünümler AYNI "program"/"programTum" state'ini kullandığı için TEK bir
  // abonelik hepsini birden kapsıyor.
  //
  // Sadece GERÇEK bir değişiklik olduğunda tetiklenir — periyodik bir
  // "her X saniyede bir yenile" değildir; hiçbir şey değişmezse hiçbir şey
  // olmaz. Kullanıcının o an doldurmakta olduğu formu (Yeni Ders Saati Ekle)
  // silmez — sadece arka plandaki listeyi (program/programTum) tazeler.
  //
  // NOT: Supabase projesinde "ders_programi" tablosunda Realtime'ın açık
  // olması gerekiyor — bkz. yoklama_canli_guncelleme_ac.sql (Yoklama Al
  // için gönderilen dosya) — AYNI ayar burada da geçerli, zaten
  // çalıştırdıysanız ekstra bir şey yapmanıza gerek yok.
  useEffect(() => {
    const kanal = supabase
      .channel('ders-programi-degisiklik-genel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ders_programi' }, () => veriyiYenile())
      .subscribe()
    return () => {
      supabase.removeChannel(kanal)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Müsaitlik tablosunda boş bir hücreye tıklanınca çağrılır: hücrenin
  // öğretmen/gün/saat bilgisini forma iletir ve forma doğru yumuşak kaydırır.
  function hucreTiklandi(bilgi) {
    // Müsaitlik tablosundan boş bir hücreye tıklanması, "yeni ders ekleme"
    // akışıdır — o an bir dersi düzenliyorsak (Düzenle modu) önce onu iptal
    // edip forma karışmasını önlüyoruz.
    setDuzenlenenDers(null)
    // Aynı öğretmen/tarih için, az önce seçilen hücrenin HEMEN YANINDAKİ
    // (bir sonraki 30dk'lık) sütuna tıklanırsa, bunu "arka arkaya bir ders daha"
    // isteği olarak yorumluyoruz: yeni dersin başlangıcını, önceki dersin
    // bitişinden (başlangıç+45dk) 10 dakika sonrasına otomatik ayarlıyoruz —
    // Bire Bir sayfasındaki "45 dakika ders + 10 dakika ara" düzeniyle tutarlı
    // olsun diye. Art arda (3., 4. kutu...) tıklanırsa da aynı mantık zincirlenir.
    const ardisikMi =
      seciliHucre &&
      seciliHucre.ogretmenId === bilgi.ogretmenId &&
      seciliHucre.tarih === bilgi.tarih &&
      bilgi.baslangic === saateDakikaEkle(seciliHucre.baslangic, 30)
    const formBaslangic = ardisikMi ? saateDakikaEkle(seciliHucre.hesaplananBaslangic, 45 + 10) : bilgi.baslangic

    setDoldurBilgisi({ ...bilgi, baslangic: formBaslangic })
    // "baslangic" burada tıklanan GERÇEK kutu (vurgu/işaretleme için),
    // "hesaplananBaslangic" ise forma yazılan (bir sonraki zincirleme hesap için).
    setSeciliHucre({ ogretmenId: bilgi.ogretmenId, tarih: bilgi.tarih, baslangic: bilgi.baslangic, hesaplananBaslangic: formBaslangic })
    // NOT: burada bilerek forma otomatik kaydırma (scrollIntoView) YAPILMIYOR —
    // hızlı seçim zaten müsaitlik tablosundan yapılıyor, sayfanın kendiliğinden
    // aşağı kayması istenmiyor (kullanıcı isteğiyle kaldırıldı).
  }

  // Ders eklendiğinde ya da taslağa kaydedildiğinde hem veriyi yeniler hem de
  // müsaitlik tablosundaki koyu işareti kaldırır.
  function dersEklendiVeyaTaslaklandi() {
    setSeciliHucre(null)
    veriyiYenile()
  }

  // Tablodaki "Düzenle" butonuna basılınca çağrılır: formu düzenlenecek ders
  // bilgisiyle doldurur ve forma kaydırır (kaydırma DersEkleForm içindeki
  // useEffect'te yapılıyor).
  function duzenle(d) {
    setDoldurBilgisi(null)
    setSeciliHucre(null)
    setDuzenlenenDers(d)
  }

  // Günlük Müsaitlik tablosundaki ✏️ butonuna basılınca çağrılır — sadece bir
  // id geliyor (MusaitlikTablosu kendi başına tam kaydı tutmuyor), o yüzden
  // burada "program" state'i içinden tam kaydı bulup mevcut duzenle() akışına
  // (aşağıdaki forma kaydırma) yönlendiriyoruz.
  function musaitlikTablosundanDuzenle(id) {
    const d = program.find((p) => p.id === id)
    if (d) duzenle(d)
  }

  // Günlük Müsaitlik tablosunun ✏️/✕ ikonları ve "dolu" hücre gösterimi için
  // kullandığı liste — normal "program" (sadece aktif) DEĞİL, bu özel türetilmiş
  // liste. Amaç: kullanıcı Günlük Müsaitlik'in tarih ok/kutusuyla GEÇMİŞ bir
  // güne (ör. 1 Ağustos) döndüğünde, o gün sonradan silinmiş (pasif yapılmış)
  // bir ders varsa bile "o gün bu ders gerçekten oradaydı" diye göstermeye
  // devam etmesi — "sildim ama geçmişte hâlâ orada duruyormuş gibi
  // görünüyor" şikâyetinin kök nedeni, bu görünümün SADECE canlı/aktif
  // programı bilmesiydi, "o tarihte ne vardı"yı değil.
  //
  // Kural iki yönlü çalışıyor:
  // 1) SİLİNEN dersler: hâlâ aktifse HER ZAMAN gösterilir, pasifse sadece
  //    pasif yapıldığı tarih (pasif_tarihi) D'den KESİNLİKLE SONRAYSA
  //    gösterilir (bkz. aşağıdaki "DÜZELTME 3" -- D'nin KENDİSİ artık hiç
  //    sayılmıyor, bkz. not).
  // 2) YENİ EKLENEN dersler: bu, ikinci bir hatanın da kök nedeniydi — "bir
  //    hafta sonrasına yeni ders açınca, bir hafta ÖNCESİNE dönüldüğünde de
  //    o ders 'vardı ama yoklaması alınmamış' gibi görünüyor" şikâyeti.
  //    Sebep: aktif bir satırın hiçbir ALT tarih sınırı yoktu — HER tarihte
  //    (geçmiş dahil, o satır hiç var olmasa bile) gösteriliyordu. Artık
  //    aktif bir ders, sadece created_at'i (oluşturulma tarihi) D'den sonra
  //    DEĞİLSE (yani D'de zaten var olduğu tarihte) gösteriliyor.
  //
  // 3) DÜZELTME (2026-11): "pasif_tarihi'nin KENDİSİ de sayılır (gösterilir)"
  //    kuralı DAHA ÖNCE sadece D=BUGÜN özel durumunda devre dışı
  //    bırakılıyordu (bugün silinen bir ders hemen kaybolsun diye) — ama bu
  //    istisna SADECE o gün hâlâ "bugün" İKEN çalışıyordu. Birkaç gün sonra
  //    takvim ilerleyip o tarih artık "bugün" olmaktan çıkınca, istisna
  //    devre dışı kalıyor ve genel kural ("pasif_tarihi'nin kendisi de
  //    sayılır") yeniden devreye girip SİLİNMİŞ ders o güne dönüldüğünde
  //    hortlak gibi GERİ GELİYORDU (kullanıcı bildirimi: "19.11'de sildim,
  //    o gün kayboldu, ama bugün 22.11 olunca 19.11'e bakınca ders yine
  //    görünüyor" — bkz. Suat Kara/Hakan Adil vakası, dört ders saati).
  //    Kalıcı çözüm: "pasif_tarihi'nin kendisi de sayılır" kuralı TAMAMEN
  //    kaldırıldı — artık D=pasif_tarihi (D'nin KENDİSİ) HER ZAMAN gizli,
  //    ister bugün ister geçmişte bir tarih olsun; D SADECE pasif_tarihi'nden
  //    KESİNLİKLE ÖNCEki bir günse ders hâlâ "o gün oradaydı" diye görünmeye
  //    devam ediyor. Böylece hem bugün silme hâlâ anında yansıyor hem de
  //    günler sonra o tarihe dönülünce ders bir daha asla geri gelmiyor.
  // ÖNEMLİ DÜZELTME 4: bu filtre önceden bir slotta (sınıf+gün+saat) o
  // tarihte "geçerli" sayılan TÜM satırları döndürüyordu — ama bir ders
  // başka bir öğretmene devredildiğinde, admin genelde önce YENİ öğretmen
  // için yeni satırı ekliyor, ESKİ satırı (pasif_tarihi) günler sonra
  // siliyor. Bu ara dönemde HEM eski HEM yeni satır aynı anda "o tarihte
  // geçerli" sayılıp Günlük Müsaitlik'te İKİSİ BİRDEN (farklı öğretmen
  // satırlarında, aynı sınıf) görünebiliyordu — "geçmiş bir tarihe gidince
  // her şey karmakarışık oluyor" şikâyetinin kaynağı buydu (aynı kök neden
  // GunlukProgramListesi.jsx'te de düzeltildi). Artık her slot için SADECE
  // o tarihten önce/o tarihte başlamış olanların EN YENİSİ seçiliyor.
  const musaitlikIcinProgram = useMemo(() => {
    if (!musaitlikTarihi) return program
    const gruplar = new Map() // sınıf+gün+saat -> satır dizisi
    for (const d of programTum) {
      const anahtar = `${d.sinif_id || d.id}|${d.gun}|${d.baslangic_saat}-${d.bitis_saat}`
      if (!gruplar.has(anahtar)) gruplar.set(anahtar, [])
      gruplar.get(anahtar).push(d)
    }
    const sonuc = []
    for (const satirlar of gruplar.values()) {
      let enYeni = null
      let enYeniEsasTarih = null
      for (const d of satirlar) {
        // "baslangic_tarihi" elle girilmişse (bkz. DersEkleForm'daki opsiyonel
        // alan), o tarih created_at'in YERİNE esas alınır — kullanıcı bugün
        // bir ders eklerken "aslında bu 9 Ağustos'tan itibaren geçerli olsun"
        // diye işaretlediyse, bugüne (ve arasındaki günlere) sızmaması için.
        // Boşsa eskisi gibi created_at (eklendiği tarih) kullanılır. Ama SADECE
        // created_at'inden SONRAKİ bir baslangic_tarihi güvenilir (bkz.
        // esasTarihHesapla üstündeki not) — geçmişe dönük/yanlış girilmiş bir
        // tarih, henüz var olmayan bir satırı geçmişe "sızdırmasın" diye.
        const esasTarih = esasTarihHesapla(d)
        if (esasTarih && esasTarih > musaitlikTarihi) continue
        if (d.aktif === false) {
          // >= : pasif_tarihi'nin KENDİSİ de artık HER ZAMAN gizli (bkz.
          // yukarıdaki "DÜZELTME (2026-11)" notu) -- sadece KESİNLİKLE
          // ÖNCEki bir tarihte ders hâlâ "o gün oradaydı" diye gösteriliyor.
          if (!d.pasif_tarihi || musaitlikTarihi >= d.pasif_tarihi) continue
        }
        const karsilastirma = `${esasTarih || ''}T${d.created_at || ''}`
        const enYeniKarsilastirma =
          enYeniEsasTarih !== null ? `${enYeniEsasTarih || ''}T${enYeni.created_at || ''}` : null
        if (!enYeni || karsilastirma > enYeniKarsilastirma) {
          enYeni = d
          enYeniEsasTarih = esasTarih
        }
      }
      if (enYeni) sonuc.push(enYeni)
    }
    return sonuc
  }, [programTum, program, musaitlikTarihi])

  // Öğretmen, Ders Programı'na karışık gösterilen kendi tekil bire bir
  // dersinde Geldi/Gelmedi'ye tıklayınca — BireBir.jsx'teki aynı isimli
  // fonksiyonla (durumDegistir) birebir aynı davranış: "Geldi" zaten borç
  // eklenmiş bir kaydı "Gelmedi"ye çevirmek onay istiyor, diğer geçişler
  // istemiyor.
  async function bireBirDurumDegistir(yoklamaId, mevcutDurum, yeniDurum, tarih) {
    if (mevcutDurum === yeniDurum) return
    // İleri tarihli (henüz gerçekleşmemiş) bir dersin yoklamasını öğretmen
    // doğrudan "Geldi"/"Gelmedi" diye işaretleyemesin — ders daha olmadan
    // yoklama alınması anlamsız, ayrıca "Geldi" borç da ekliyor. Sadece bugün
    // ya da geçmiş tarihli derslerde durum değiştirilebilir.
    if (tarih && tarih > yerelBugunTarihi()) {
      alert('Bu ders ileri tarihli, henüz yoklama alınamaz.')
      return
    }
    if (mevcutDurum === 'geldi' && yeniDurum === 'gelmedi') {
      if (!confirm('Bu ders "Geldi" olarak işaretliydi ve öğrenciye borç eklenmişti. "Gelmedi" yapmak istediğinize emin misiniz? (borç kaldırılacak)')) return
    }
    const { error } = await supabase.from('bire_bir_yoklama').update({ durum: yeniDurum }).eq('id', yoklamaId)
    if (error) alert('Hata: ' + error.message)
    else veriyiYenile()
  }

  const ogrenciAdMap = useMemo(() => new Map(ogrenciler.map((o) => [o.id, o.ad_soyad])), [ogrenciler])

  // Yönetici için "Bire Bir Öğrenciler" sekmesi: TÜM kayıtlı öğrencileri değil,
  // sadece o an bire bir dersi OLAN öğrencileri, veli/öğrenci tarafındaki
  // BireBirDerslerimBolumu ile AYNI görünümde (gün gün haftalık + o haftaki
  // tekil dersler) gösterir. Veri zaten yukarıda tüm yönetici için çekilen
  // bireBirAtamalar (tüm atamalar, ogrenciler(ad_soyad) join'li) ve
  // bireBirYoklamalar (tüm satırlar) state'lerinden türetiliyor — ayrıca bir
  // sorgu atmaya gerek yok.

  // Dropdown'daki öğrenci listesi — bugün/bu hafta bire bir dersi olmasa bile,
  // aktif bir haftalık ataması VEYA herhangi bir tarihte (geçmiş/gelecek) tekil
  // bire bir/soru çözümü kaydı OLAN her öğrenci burada listelenir. Böylece
  // kullanıcı örneğin "Yiğit Atiği"yi seçtiğinde, o hafta hiç dersi olmasa
  // bile "bu hafta dersi yok" diye doğru şekilde gösterebiliyoruz — öğrenci
  // listeden aniden kaybolmuyor.
  const bireBirOgrenciListesi = useMemo(() => {
    if (!isYonetici) return []
    const map = new Map()
    ;(bireBirAtamalar || []).forEach((a) => {
      if (a.aktif === true && a.ogrenci_id) {
        map.set(a.ogrenci_id, a.ogrenciler?.ad_soyad || ogrenciAdMap.get(a.ogrenci_id) || 'Bilinmeyen öğrenci')
      }
    })
    ;(bireBirYoklamalar || []).forEach((y) => {
      if (!y.atama_id && y.ogrenci_id && !map.has(y.ogrenci_id)) {
        map.set(y.ogrenci_id, ogrenciAdMap.get(y.ogrenci_id) || 'Bilinmeyen öğrenci')
      }
    })
    return Array.from(map.entries())
      .map(([id, ad]) => ({ id, ad }))
      .sort((a, b) => a.ad.localeCompare(b.ad, 'tr'))
  }, [isYonetici, bireBirAtamalar, bireBirYoklamalar, ogrenciAdMap])

  const seciliBireBirOgrenciAdi = seciliBireBirOgrenciId
    ? bireBirOgrenciListesi.find((o) => o.id === seciliBireBirOgrenciId)?.ad || null
    : null

  // Seçili haftanın (bireBirHaftaOfseti ile ◀/▶ değişir) Pazartesi ve Pazar
  // tarihleri — tekil (tarihli) bire bir derslerini bu aralığa sınırlamak
  // için. Haftalık (her hafta tekrarlanan) atamalar zaten belirli bir tarihe
  // bağlı değil, o yüzden onlar hafta seçiminden etkilenmiyor.
  const bireBirHaftaSinirlari = useMemo(() => {
    const bugun = yerelBugunTarihi()
    const gunNo = gunNumaraTarihten(bugun)
    const buHaftaPazartesi = gunEkle(bugun, -(gunNo - 1))
    const pazartesi = gunEkle(buHaftaPazartesi, bireBirHaftaOfseti * 7)
    const pazar = gunEkle(pazartesi, 6)
    return { pazartesi, pazar }
  }, [bireBirHaftaOfseti])

  const bireBirHaftaEtiketi = useMemo(() => {
    const fmt = (s) => new Date(s + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })
    return `${fmt(bireBirHaftaSinirlari.pazartesi)} – ${fmt(bireBirHaftaSinirlari.pazar)}`
  }, [bireBirHaftaSinirlari])

  const tumBireBirHaftalik = useMemo(() => {
    if (!isYonetici) return []
    return (bireBirAtamalar || [])
      .filter((a) => a.aktif === true && a.ogrenci_id && (!seciliBireBirOgrenciId || a.ogrenci_id === seciliBireBirOgrenciId))
      .map((a) => {
        const og = ogretmenler.find((o) => o.id === a.ogretmen_profile_id)
        return {
          ...a,
          ogretmen_adi: og?.ad_soyad || null,
          ogretmen_brans: og?.brans || null,
          ogrenci_adi: a.ogrenciler?.ad_soyad || ogrenciAdMap.get(a.ogrenci_id) || 'Bilinmeyen öğrenci',
        }
      })
  }, [isYonetici, bireBirAtamalar, ogretmenler, ogrenciAdMap, seciliBireBirOgrenciId])

  const tumBireBirTekSeferlik = useMemo(() => {
    if (!isYonetici) return []
    const { pazartesi, pazar } = bireBirHaftaSinirlari
    return (bireBirYoklamalar || [])
      .filter(
        (y) =>
          !y.atama_id &&
          y.ogrenci_id &&
          y.tarih >= pazartesi &&
          y.tarih <= pazar &&
          (!seciliBireBirOgrenciId || y.ogrenci_id === seciliBireBirOgrenciId)
      )
      .map((y) => {
        const og = ogretmenler.find((o) => o.id === y.ogretmen_profile_id)
        return {
          ...y,
          ogretmen_adi: og?.ad_soyad || null,
          ogretmen_brans: og?.brans || null,
          ogrenci_adi: ogrenciAdMap.get(y.ogrenci_id) || 'Bilinmeyen öğrenci',
        }
      })
      .sort(
        (x, y) =>
          (x.tarih || '').localeCompare(y.tarih || '') || (x.baslangic_saat || '').localeCompare(y.baslangic_saat || '')
      )
  }, [isYonetici, bireBirYoklamalar, ogretmenler, ogrenciAdMap, bireBirHaftaSinirlari, seciliBireBirOgrenciId])

  // "Bire bir alan öğrenci" sayısı — SEÇİLİ HAFTADA haftalık atama VEYA o
  // haftaki tekil ders sahibi olan öğrencilerin tekrarsız (unique) toplamı,
  // sekme başlığındaki özet cümle için.
  const bireBirOgrenciSayisi = useMemo(() => {
    const idler = new Set()
    tumBireBirHaftalik.forEach((d) => idler.add(d.ogrenci_id))
    tumBireBirTekSeferlik.forEach((d) => idler.add(d.ogrenci_id))
    return idler.size
  }, [tumBireBirHaftalik, tumBireBirTekSeferlik])

  // Seçili haftanın Pazartesi'den Pazar'a 7 gerçek tarihi (gün no 1-7 -> index
  // 0-6) — hem tablo başlıklarında ("Pazartesi 21 Eylül" gibi) hem de tekil
  // (tarihli) derslerin hangi gün sütununa düşeceğini bulmak için kullanılıyor.
  const bireBirHaftaGunTarihleri = useMemo(
    () => Array.from({ length: 7 }, (_, i) => gunEkle(bireBirHaftaSinirlari.pazartesi, i)),
    [bireBirHaftaSinirlari]
  )

  // "Bire Bir Öğrenciler" sekmesindeki TABLO görünümü için — kullanıcı
  // isteğiyle eklendi: liste görünümünün yanına, her öğrencinin SEÇİLİ
  // HAFTADA (Pazartesi-Pazar) hangi gün hangi dersi olduğunu tek bakışta
  // gösteren bir tablo. Satır: öğrenci, sütun: gün (o haftanın gerçek
  // tarihiyle). Hem haftalık (her hafta tekrarlanan, d.gun'a göre) hem tekil
  // (o haftaki gerçek tarihe göre) dersler AYNI hücrede birleştiriliyor —
  // öğretmene göre değil öğrenciye göre baktığı için, aynı öğrencinin aynı
  // gün birden fazla dersi varsa (nadir ama mümkün) hücrede alt alta listelenir.
  const bireBirTabloSatirlari = useMemo(() => {
    const ogrenciMap = new Map() // ogrenci_id -> { ad, gunler: [[],[],[],[],[],[],[]] }
    function kaydiBul(ogrenciId, ad) {
      if (!ogrenciMap.has(ogrenciId)) {
        ogrenciMap.set(ogrenciId, { ad, gunler: Array.from({ length: 7 }, () => []) })
      }
      return ogrenciMap.get(ogrenciId)
    }
    tumBireBirHaftalik.forEach((d) => {
      const idx = (d.gun || 1) - 1
      if (idx < 0 || idx > 6) return
      const kayit = kaydiBul(d.ogrenci_id, d.ogrenci_adi)
      kayit.gunler[idx].push({
        id: d.id,
        ogretmen_adi: d.ogretmen_adi,
        ogretmen_brans: d.ogretmen_brans,
        baslangic: d.baslangic_saat,
        bitis: d.bitis_saat,
      })
    })
    tumBireBirTekSeferlik.forEach((y) => {
      const idx = bireBirHaftaGunTarihleri.indexOf(y.tarih)
      if (idx === -1) return
      const kayit = kaydiBul(y.ogrenci_id, y.ogrenci_adi)
      kayit.gunler[idx].push({
        id: y.id,
        ogretmen_adi: y.ogretmen_adi,
        ogretmen_brans: y.ogretmen_brans,
        baslangic: y.baslangic_saat,
        bitis: y.bitis_saat,
      })
    })
    // Her gün hücresinin içindeki dersleri saate göre sırala.
    ogrenciMap.forEach((kayit) => {
      kayit.gunler.forEach((liste) => liste.sort((a, b) => (a.baslangic || '').localeCompare(b.baslangic || '')))
    })
    return Array.from(ogrenciMap.entries())
      .map(([ogrenciId, v]) => ({ ogrenciId, ad: v.ad, gunler: v.gunler }))
      .sort((a, b) => (a.ad || '').localeCompare(b.ad || '', 'tr'))
  }, [tumBireBirHaftalik, tumBireBirTekSeferlik, bireBirHaftaGunTarihleri])

  // Plan adı kutusundaki öneriler — şu an var olan (silinmemiş) tüm isimli
  // planlar, aktifPlanAdi'yla eşleşenlere göre filtrelenmiş. Muhasebe.jsx'teki
  // Öğrenci Seç kutusuyla aynı mantık, native datalist yerine.
  const mevcutPlanAdlari = useMemo(
    () => [...new Set(taslaklar.filter((t) => t.plan_adi).map((t) => t.plan_adi))],
    [taslaklar]
  )
  const gorunenPlanOnerileri = mevcutPlanAdlari.filter((ad) => {
    const aranan = aktifPlanAdi.trim().toLocaleLowerCase('tr-TR')
    return !aranan || ad.toLocaleLowerCase('tr-TR').includes(aranan)
  })

  async function sil(id) {
    // Taslak Modu açıkken (ve bir plan adı girilmişse), bu dersi ARTIK ANINDA
    // canlı programdan düşürmüyoruz — kullanıcı isteğiyle: "taslak modunda
    // dersleri silersem [canlı] dersleri silmeyi etkilemesin, ama taslak
    // modunu yayınlarsam taslak modundaki dersler geçerli olsun". Bunun
    // yerine "sinif_kaldir" türünde bir taslak oluşturuyoruz — bu taslak
    // Taslaklarım listesinde "Kaldırılacak" olarak görünür, gerçek silme
    // (ders_programi.aktif = false) SADECE o taslak yayınlanınca çalışır
    // (bkz. TaslaklarimDersProgrami'deki yayinla()). Taslak Modu kapalıyken
    // davranış eskisi gibi: onay + ANINDA soft-delete.
    if (taslakModuAcik && aktifPlanAdi.trim()) {
      const ders = program.find((p) => p.id === id)
      if (!ders) return
      const dersEtiket = ders.ders_adi || ders.sinif_adi || 'bu ders'
      if (
        !confirm(
          `"${dersEtiket}" (${GUNLER[ders.gun]} ${saatGoster(ders.baslangic_saat)}–${saatGoster(ders.bitis_saat)}) dersini "${aktifPlanAdi.trim()}" planında KALDIRILACAK olarak işaretlemek istediğinize emin misiniz? Ders şimdi silinmeyecek — gerçek silme işlemi ancak bu planı yayınladığınızda gerçekleşecek. "Taslaklarım" listesinden istediğiniz an vazgeçebilirsiniz.`
        )
      )
        return
      const { error } = await supabase.from('taslaklar').insert({
        tur: 'sinif_kaldir',
        veri: {
          ders_programi_id: id,
          ders_adi: ders.ders_adi,
          sinif_adi: ders.sinif_adi,
          sinif_id: ders.sinif_id,
          gun: ders.gun,
          baslangic_saat: ders.baslangic_saat,
          bitis_saat: ders.bitis_saat,
          ogretmen_profile_id: ders.ogretmen_profile_id,
        },
        olusturan_profile_id: profile?.id,
        plan_adi: aktifPlanAdi.trim(),
      })
      if (error) alert('Hata: ' + error.message)
      else veriyiYenile()
      return
    }

    if (!confirm('Bu ders saatini silmek istediğinize emin misiniz? Ders artık programdan (bu hafta dahil bundan sonraki tüm haftalardan) kalkacak. Geçmiş yoklama kayıtları SİLİNMEZ, korunur ve ileride geçmişe dönük raporlarda (Yoklama Raporu vb.) hangi derse ait olduğuyla birlikte görünmeye devam eder.')) return
    // ÖNEMLİ MİMARİ DÜZELTME (üç ayrı hatalı deneme sonrası): "ders_programi"
    // satırı belirli bir TARİHE değil, haftanın GÜNÜNE bağlı tekrarlayan bir
    // şablon (ör. "her Cumartesi 11:45") — yani geçen haftanın VE gelecek
    // haftanın Cumartesi dersi AYNI ders_programi_id'yi paylaşıyor. Bu satırı
    // GERÇEKTEN silmek (hard delete), bağlı geçmiş "yoklama" kayıtlarını
    // silmesek bile, o kayıtların "hangi derse ait olduğu" bilgisini
    // (ders_programi_id join'i) koparıyordu — kullanıcının "ileride geçmiş
    // günlere dönüp hangi dersi yapmışız diye kontrol edeceğim" ihtiyacını
    // karşılamıyordu.
    //
    // Çözüm: artık HİÇ silmiyoruz — "aktif" kolonunu false yapıyoruz (soft
    // delete, bkz. ders_programi_aktif.sql). Canlı program görünümleri
    // (Tablo/Liste/Müsaitlik/Yoklama Al) sadece aktif=true satırları
    // gösterdiği için ders anında "programdan kalkmış" gibi davranır, ama
    // satır veritabanında durduğu için geçmiş yoklama kayıtları (Yoklama
    // Raporu, Öğrenci Zaman Çizelgesi vb.) hep doğru ders adı/saatiyle
    // görünmeye devam eder — hiçbir tarih sınırı/kopma mantığına gerek kalmaz.
    // "pasif_tarihi" ayrıca ne zaman silindiğini de tutuyor (bkz.
    // ders_programi_pasif_tarihi.sql) — Günlük Müsaitlik tablosunda GEÇMİŞ bir
    // tarihe dönüldüğünde "o gün bu ders gerçekten oradaydı" diye
    // gösterebilmek için (bkz. musaitlikIcinProgram).
    const { error } = await supabase
      .from('ders_programi')
      .update({ aktif: false, pasif_tarihi: yerelBugunTarihi() })
      .eq('id', id)
    if (error) alert('Hata: ' + error.message)
    else veriyiYenile()
  }

  // Taslak Modu üstündeki plan adı kutusunun yanındaki "Bu Planı Sil" butonu —
  // aktif plana ait TÜM taslakları (sınıf dersi, kaldırma, bire bir, soru
  // çözümü — hepsi, tur farkı gözetmeksizin) tek seferde siler. Aşağıdaki
  // "Taslaklarım" listesi SADECE tur='sinif'/'sinif_kaldir' taslakları
  // gösterdiği için (bire bir/soru çözümü taslakları orada hiç görünmez),
  // kullanıcı sadece bire-bir taslaklardan oluşan bir planı o listeden asla
  // silemiyordu — bu buton, listede hiçbir şey görünmese bile HER ZAMAN
  // erişilebilir olsun diye plan adı kutusunun hemen yanına eklendi.
  const aktifPlanaAitTaslakSayisi = aktifPlanAdi.trim()
    ? taslaklar.filter((t) => t.plan_adi === aktifPlanAdi.trim()).length
    : 0
  async function aktifPlaniSil() {
    const ad = aktifPlanAdi.trim()
    if (!ad) return
    const sayi = aktifPlanaAitTaslakSayisi
    if (sayi === 0) {
      alert(`"${ad}" planında bekleyen hiç taslak yok.`)
      return
    }
    if (
      !confirm(
        `"${ad}" planındaki TÜM taslakları (${sayi} tane — sınıf dersi, bire bir, soru çözümü, hepsi dahil) silmek istediğinize emin misiniz? Bu işlem geri alınamaz.`
      )
    )
      return
    const { error } = await supabase.from('taslaklar').delete().eq('plan_adi', ad)
    if (error) alert('Hata: ' + error.message)
    else veriyiYenile()
  }

  // Öğretmen rolü "Ders Programı" sayfasını açtığında, aşağıdaki Tablo/Liste
  // görünümü eskiden HAM "program"ı (okulun TÜM sınıflarının, TÜM
  // öğretmenlerinin dersleri) gösteriyordu — öğretmen kendi programına
  // baktığını sanırken aslında herkesin programını görüyordu. Artık öğretmen
  // için sadece KENDİ atandığı ders saatleri süzülüyor. (Yönetici tarafındaki
  // Ders Ekleme Aracı / Günlük Program Listesi / Müsaitlik Tablosu hâlâ ham
  // "program"ı kullanıyor — orada müsaitlik kontrolü için okulun tamamını
  // görmesi gerekiyor, bkz. aşağıdaki MusaitlikTablosu/GunlukProgramListesi.)
  const isOgretmen = profile?.rol === 'ogretmen'
  // Öğretmen için varsayılan görünüm Tablo değil Liste olsun — asıl işi
  // ("Yoklama / Konu İşle" butonuna tıklamak) Liste görünümünde daha kolay
  // görülüyor. Sadece BİR KEZ, profil yüklenip öğretmen olduğu anlaşılınca
  // ayarlanıyor — öğretmen daha sonra elle Tablo'ya geçerse tekrar
  // Liste'ye zorla döndürülmez.
  useEffect(() => {
    if (isOgretmen) setGorunum('liste')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOgretmen])
  // Veli/öğrenci için de sayfa ilk açıldığında varsayılan görünüm Liste olsun
  // (Tablo değil) — liste daha okunaklı bulunuyor. Öğretmen tarafına
  // dokunulmuyor, o zaten yukarıdaki effect ile Liste'ye ayarlanıyor. Sadece
  // BİR KEZ ayarlanır, kullanıcı sonra elle Tablo'ya geçerse geri zorlanmaz.
  useEffect(() => {
    if (isVeliYaDaOgrenci) setGorunum('liste')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVeliYaDaOgrenci])
  // Öğretmenin Soru Çözümü seansları, sınıf dersleriyle AYNI tabloda/listede
  // görünsün diye (ayrı bir bölüm olarak değil) burada normal ders programı
  // satırlarıyla aynı şekle çevrilip kendiProgram'a ekleniyor. Belirli bir
  // TARİHE bağlı olsalar da (haftalık tekrar eden bir "gun" değil), o tarihin
  // hangi haftanın gününe denk geldiği hesaplanıp o güne yerleştiriliyor.
  const kendiProgram = isOgretmen
    ? [
        ...program.filter((p) => p.ogretmen_profile_id === profile.id),
        ...soruCozumuSeanslarim.map((s) => ({
          id: `sc-${s.id}`,
          gun: gunNumaraTarihten(s.tarih),
          baslangic_saat: s.baslangic_saat,
          bitis_saat: s.bitis_saat,
          ders_adi: 'Soru Çözümü',
          sinif_adi: null,
          ogretmen_adi: null,
          ogretmen_profile_id: profile.id,
        })),
        // Öğretmenin kendi TEKİL bire bir dersleri — Soru Çözümü ile aynı
        // şekilde sentetik satır olarak ekleniyor, ama _bireBir işareti
        // sayesinde Tablo/Liste render'ı bunlarda "Yoklama / Konu" yerine
        // basit Geldi/Gelmedi butonlarını gösteriyor (bkz. aşağıdaki JSX).
        ...bireBirTekilSeanslarim.map((y) => ({
          id: `bb-${y.id}`,
          gun: gunNumaraTarihten(y.tarih),
          tarih: y.tarih,
          baslangic_saat: y.baslangic_saat,
          bitis_saat: y.bitis_saat,
          ders_adi: `Bire Bir · ${y.ogrenci_adi || 'Öğrenci'}`,
          sinif_adi: null,
          ogretmen_adi: null,
          ogretmen_profile_id: profile.id,
          _bireBir: true,
          _yoklamaId: y.id,
          _durum: y.durum,
        })),
      ]
    : // Kullanıcı isteğiyle: birden fazla çocuğu olan veli/öğrenci için sınıf
      // programı artık YUKARIDAKİ seçim kutusunda seçilen TEK çocuğa göre
      // filtreleniyor — önceden "program" (RLS'nin döndürdüğü, velinin TÜM
      // çocuklarının sınıf derslerini içeren liste) hiç filtrelenmeden
      // gösteriliyordu, bu da iki çocuğu farklı sınıflardaysa ikisinin
      // programının TEK bir haftalık tabloda karışık görünmesine yol
      // açıyordu. Henüz bir çocuk seçilmediyse (cocukSecimiGerekli) boş dizi
      // döner — aşağıdaki "yukarıdan bir öğrenci seçin" mesajı gösterilir.
      isVeliYaDaOgrenci && birdenFazlaCocukMu
      ? seciliCocukId
        ? program.filter((p) => p.sinif_id && (sinifIdCocukIdleri.get(p.sinif_id) || []).includes(seciliCocukId))
        : []
      : program

  const gunlereGore = GUNLER.map((_, gun) =>
    kendiProgram
      .filter((p) => p.gun === gun)
      .sort((a, b) => (a.baslangic_saat || '').localeCompare(b.baslangic_saat || '') || dersTuruSirasi(a) - dersTuruSirasi(b))
  ).slice(1)

  // Tablo görünümü için: programdaki tüm benzersiz başlangıç saatleri, sıralı satırlar olarak.
  const saatSatirlari = [...new Set(kendiProgram.map((p) => saatKisalt(p.baslangic_saat)))].sort()

  function hucreDersleri(gun, saat) {
    return kendiProgram
      .filter((p) => p.gun === gun && saatKisalt(p.baslangic_saat) === saat)
      .sort((a, b) => (a.baslangic_saat || '').localeCompare(b.baslangic_saat || '') || dersTuruSirasi(a) - dersTuruSirasi(b))
  }

  // Veli/öğrenci için sınıf ders programı (tablo/liste) sadece bu sekme
  // seçiliyken gösterilir; öğretmen için sekme hiç yok, her zaman gösterilir.
  // Yönetici için ise bu alttaki genel haftalık tablo artık GÖSTERİLMİYOR —
  // yöneticinin zaten "Ders Ekleme Aracı" (Müsaitlik Tablosu) ve "Günlük
  // Program Listesi" sekmeleri var, aynı bilgiyi tekrar aşağıda kalabalık
  // bir haftalık tabloyla göstermek gereksizdi.
  const sinifProgramiGoster = isYonetici ? false : !isVeliYaDaOgrenci || veliSekme === 'program'
  // Birden fazla çocuğu olan veli/öğrenci henüz yukarıdan bir çocuk seçmediyse
  // — ne sınıf programı ne de Bire Bir listesi gösterilir, bunun yerine
  // "yukarıdan bir öğrenci seçin" uyarısı çıkar (bkz. kendiProgram tanımı).
  const cocukSecimiGerekli = isVeliYaDaOgrenci && birdenFazlaCocukMu && !seciliCocukId

  // Bugünün gün numarası (1=Pazartesi...7=Pazar) — hem Tablo'da o günün
  // sütun başlığını turuncu yapmak hem de sayfa açılır açılmaz o güne
  // otomatik kaymak için.
  const bugunGunNo = gunNumaraTarihten(yerelBugunTarihi())

  useEffect(() => {
    // Veli/öğrenci "Bire Bir" sekmesine geçince bu bölüm DOM'dan tamamen
    // kalkıyor (sinifProgramiGoster false oluyor); "Ders Programı"na geri
    // dönüldüğünde ise YENİDEN monte ediliyor. Önceki "zaten kaydırdım"
    // bilgisini burada sıfırlamazsak, geri dönüşte gorunum değeri aynı
    // kaldığı için hiç kaydırma yapılmıyor ve sayfa en baştan (Pazartesi)
    // görünüyordu — asıl bug buradaydı.
    if (!sinifProgramiGoster) {
      sonKaydirilanGorunum.current = null
      return
    }
    if (loading || kendiProgram.length === 0) return
    // Aynı görünümde (ör. Geldi/Gelmedi tıklanınca) her render'da tekrar
    // kaydırmasın diye, sadece görünüm değiştiğinde (ilk yüklemede, sekmeler
    // arası geçişte ya da Tablo↔Liste geçişinde) bir kez kaydırıyoruz.
    if (sonKaydirilanGorunum.current === gorunum) return
    const hedef = gunRefleri.current[bugunGunNo]
    if (hedef) {
      sonKaydirilanGorunum.current = gorunum
      // requestAnimationFrame: tarayıcı yeni görünümü boyayana kadar bekle,
      // yoksa scrollIntoView eski (henüz DOM'a yazılmamış) konuma göre hesaplanabiliyor.
      requestAnimationFrame(() => {
        hedef.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })
      })
    }
  }, [gorunum, loading, kendiProgram.length, sinifProgramiGoster, bugunGunNo])

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-navy">Ders Programı</h1>
        <div className="flex items-center gap-3 flex-wrap">
          {isVeliYaDaOgrenci && (
            <div className="flex bg-white border border-gray-200 rounded-lg overflow-hidden text-sm">
              <button
                onClick={() => setVeliSekme('birebir')}
                className={`px-3 py-1.5 font-medium transition-colors ${veliSekme === 'birebir' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Bire Bir
              </button>
              <button
                onClick={() => setVeliSekme('program')}
                className={`px-3 py-1.5 font-medium transition-colors ${veliSekme === 'program' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Ders Programı
              </button>
            </div>
          )}
          {sinifProgramiGoster && (
            <div className="flex bg-white border border-gray-200 rounded-lg overflow-hidden text-sm">
              <button
                onClick={() => setGorunum('liste')}
                className={`px-3 py-1.5 font-medium transition-colors ${gorunum === 'liste' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Liste
              </button>
              <button
                onClick={() => setGorunum('tablo')}
                className={`px-3 py-1.5 font-medium transition-colors ${gorunum === 'tablo' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Tablo
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Kullanıcı isteğiyle: birden fazla çocuğu olan veli/öğrenci için tek
          bir seçim kutusu — HEM "Ders Programı" HEM "Bire Bir" sekmesini
          birlikte filtreler (Muhasebe.jsx'teki "Çocuğunuzu Seçin" ile aynı
          isimlendirme: "Öğrenci Seçin"). Tek çocuk varsa hiç gösterilmiyor. */}
      {isVeliYaDaOgrenci && birdenFazlaCocukMu && (
        <div className="mb-6 max-w-sm">
          <label className="block text-sm font-medium text-gray-700 mb-1">Öğrenci Seçin</label>
          <select
            value={seciliCocukId}
            onChange={(e) => setSeciliCocukId(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue bg-white"
          >
            <option value="">Öğrenci Seçin</option>
            {cocuklarim.map((c) => (
              <option key={c.id} value={c.id}>{c.ad_soyad}</option>
            ))}
          </select>
        </div>
      )}

      {cocukSecimiGerekli && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          <p className="text-gray-400">Devam etmek için yukarıdan bir öğrenci seçin.</p>
        </div>
      )}

      {isOgretmen && (
        <div className="bg-blue-50 border border-blue-100 text-blue-800 text-xs rounded-lg px-3 py-2 mb-4">
          💡 Bir dersinizin yanındaki <strong>"Yoklama / Konu"</strong> butonuna tıklayarak o dersin yoklamasını alabilir, aynı ekrandan o gün işlediğiniz konuyu da işaretleyebilirsiniz.
        </div>
      )}

      {isYonetici && (
        <>
          {/* ÖNEMLİ (kullanıcı isteğiyle düzeltildi — mobilde): bu sekme çubuğu
              eskiden "overflow-hidden w-fit" idi — masaüstünde 5 sekme yan
              yana rahatça sığıyordu ama DAR (mobil) ekranlarda toplam
              genişlik ekrandan taştığında "overflow-hidden" taşan kısmı
              (en sağdaki "Bire Bir Öğrenciler" sekmesi) basitçe KIRPIP
              gizliyordu — kaydırma imkanı da yoktu, o sekmeye mobilde hiç
              tıklanamıyordu. Artık dıştaki sarmalayıcı "overflow-x-auto" ile
              yatay kaydırılabiliyor, düğmeler "shrink-0 whitespace-nowrap"
              ile sıkışıp metni bölmüyor — dar ekranda parmakla sağa
              kaydırarak "Bire Bir Öğrenciler"e ulaşılabiliyor. */}
          <div
            className="overflow-x-auto mb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
            style={{ touchAction: 'pan-x pan-y' }}
          >
            <div className="flex flex-nowrap bg-white border border-gray-200 rounded-lg overflow-hidden text-sm w-fit">
              <button
                type="button"
                onClick={() => setYonetimGorunum('ekle')}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 font-medium transition-colors ${yonetimGorunum === 'ekle' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Ders Ekleme Aracı
              </button>
              <button
                type="button"
                onClick={() => setYonetimGorunum('gunluk')}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 font-medium transition-colors ${yonetimGorunum === 'gunluk' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Günlük Program Listesi
              </button>
              <button
                type="button"
                onClick={() => setYonetimGorunum('haftalik')}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 font-medium transition-colors ${yonetimGorunum === 'haftalik' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Haftalık Program
              </button>
              <button
                type="button"
                onClick={() => setYonetimGorunum('sinif')}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 font-medium transition-colors ${yonetimGorunum === 'sinif' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Sınıf Bazlı Program
              </button>
              <button
                type="button"
                onClick={() => setYonetimGorunum('birebir_ogrenciler')}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 font-medium transition-colors ${yonetimGorunum === 'birebir_ogrenciler' ? 'bg-navy text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                Bire Bir Öğrenciler
              </button>
            </div>
          </div>

          {yonetimGorunum === 'ekle' && (
            <>
              {/* Taslak Modu — sayfa üstündeki anahtar, HEM Müsaitlik
                  Tablosu'ndaki Hızlı Ekle popup'ını HEM aşağıdaki formu
                  etkiler (bkz. yukarıdaki taslakModuAcik state notu). */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-4 flex items-center gap-3 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <span className="text-sm font-semibold text-gray-700">Taslak Modu</span>
                  <button
                    type="button"
                    onClick={() => setTaslakModuAcik((v) => !v)}
                    className={`relative w-11 h-6 rounded-full transition-colors ${taslakModuAcik ? 'bg-orange' : 'bg-gray-200'}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                        taslakModuAcik ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </label>
                {taslakModuAcik && (
                  <>
                    {/* Var olan planlar için doğrudan SEÇİM kutusu — kullanıcı
                        isteğiyle eklendi: "kaç taslağım varsa onlar görünsün,
                        aynısını yazmam gerekmesin". Aşağıdaki serbest metin
                        kutusuyla birlikte çalışır: buradan seçilince o isim
                        harfi harfine (yazım hatası riski olmadan) kutuya
                        yazılır; yeni bir plan başlatmak için hâlâ aşağıdaki
                        kutuya yazılabilir. */}
                    {mevcutPlanAdlari.length > 0 && (
                      <select
                        value={mevcutPlanAdlari.includes(aktifPlanAdi.trim()) ? aktifPlanAdi.trim() : ''}
                        onChange={(e) => {
                          if (e.target.value) setAktifPlanAdi(e.target.value)
                        }}
                        className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-white min-w-[190px]"
                      >
                        <option value="">📋 Var olan bir plan seç...</option>
                        {mevcutPlanAdlari.map((ad) => (
                          <option key={ad} value={ad}>
                            {ad} ({taslaklar.filter((t) => t.plan_adi === ad).length})
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="relative flex-1 min-w-[220px]">
                      <input
                        type="text"
                        value={aktifPlanAdi}
                        onChange={(e) => setAktifPlanAdi(e.target.value)}
                        onFocus={() => setPlanOneriAcik(true)}
                        onBlur={() => setTimeout(() => setPlanOneriAcik(false), 150)}
                        placeholder='...veya yeni bir plan adı yazın (ör. "Ekim 2. Hafta Programı")'
                        // Tarayıcının KENDİ form-doldurma hafızası, aşağıdaki
                        // özel/React açılır listesinden BAĞIMSIZ olarak,
                        // silinmiş plan adlarını da hatırlamaya devam
                        // edebildiği için (native datalist ile yaşanan sorun)
                        // burada da kapatılıyor.
                        autoComplete="off"
                        className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm"
                      />
                      {/* Daha önce kullanılmış (hâlâ var olan) plan isimleri
                          öneri olarak çıksın — Muhasebe.jsx'teki "Öğrenci Seç"
                          kutusuyla aynı, tamamen kendi yönettiğimiz açılır
                          liste (native datalist/autofill hafızasına değil,
                          her zaman güncel taslaklar state'ine dayanır). */}
                      {planOneriAcik && gorunenPlanOnerileri.length > 0 && (
                        <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                          {gorunenPlanOnerileri.map((ad) => (
                            <button
                              key={ad}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setAktifPlanAdi(ad)
                                setPlanOneriAcik(false)
                              }}
                              className="w-full text-left px-3 py-1.5 text-sm text-gray-700 hover:bg-orange-50"
                            >
                              {ad}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="text-xs text-gray-500">
                      {aktifPlanAdi.trim()
                        ? `Açık — Hızlı Ekle ve formdan eklenen dersler "${aktifPlanAdi.trim()}" planına kaydediliyor (canlıya değil). Bire Bir sayfasına geçtiğinizde de aynı plan açık gelir.`
                        : 'Devam etmeden önce bir plan adı yazın.'}
                    </span>
                    {/* Aşağıdaki "Taslaklarım" listesi sadece sınıf dersi
                        taslaklarını gösteriyor — bire bir/soru çözümü
                        taslakları o listede hiç görünmez. Bu yüzden "bütün
                        planı sil" ihtiyacı her zaman burada, listeden
                        bağımsız olarak karşılanabilsin diye eklendi. */}
                    {aktifPlanAdi.trim() && (
                      <button
                        type="button"
                        onClick={aktifPlaniSil}
                        className="text-xs text-red-500 font-semibold hover:underline whitespace-nowrap"
                        title="Bu plandaki tüm taslakları (sınıf dersi, bire bir, soru çözümü — hepsi) sil"
                      >
                        🗑 Bu Planı Sil{aktifPlanaAitTaslakSayisi > 0 ? ` (${aktifPlanaAitTaslakSayisi})` : ''}
                      </button>
                    )}
                  </>
                )}
              </div>
              <MusaitlikTablosu
                ogretmenler={aktifOgretmenler}
                dersProgrami={musaitlikIcinProgram}
                atamalar={bireBirAtamalar}
                yoklamalar={bireBirYoklamalar}
                ogrenciAdMap={ogrenciAdMap}
                onHucreTikla={hucreTiklandi}
                secili={seciliHucre}
                ogrenciler={ogrenciler}
                siniflar={siniflar}
                sinifOgrencileri={sinifOgrencileri}
                hizliEkleEtkin
                onHizliEklendi={dersEklendiVeyaTaslaklandi}
                taslakModuAcik={taslakModuAcik}
                aktifPlanAdi={aktifPlanAdi.trim()}
                taslaklar={taslaklar}
                onTarihDegisti={setMusaitlikTarihi}
                onSinifDersiSil={sil}
                onSinifDersiGuncelle={musaitlikTablosundanDuzenle}
              />
              <DersEkleForm
                siniflar={siniflar}
                ogretmenler={aktifOgretmenler}
                program={program}
                taslaklar={taslaklar}
                onEklendi={dersEklendiVeyaTaslaklandi}
                doldurBilgisi={doldurBilgisi}
                duzenlenenDers={duzenlenenDers}
                onDuzenlemeBitti={() => setDuzenlenenDers(null)}
                musaitlikTarihi={musaitlikTarihi}
                taslakModuAcik={taslakModuAcik}
                aktifPlanAdi={aktifPlanAdi}
              />
              <TaslaklarimDersProgrami
                taslaklar={taslaklar}
                siniflar={siniflar}
                ogretmenler={ogretmenler}
                program={program}
                atamalar={bireBirAtamalar}
                yoklamalar={bireBirYoklamalar}
                ogrenciAdMap={ogrenciAdMap}
                onDegisti={veriyiYenile}
              />
            </>
          )}

          {yonetimGorunum === 'gunluk' && (
            <GunlukProgramListesi
              program={program}
              programTum={programTum}
              ogretmenler={ogretmenler}
              atamalar={bireBirAtamalar}
              yoklamalar={bireBirYoklamalar}
              ogrenciAdMap={ogrenciAdMap}
            />
          )}

          {yonetimGorunum === 'haftalik' && (
            <HaftalikProgramGoruntule
              program={program}
              programTum={programTum}
              siniflar={siniflar}
              ogretmenler={ogretmenler}
              atamalar={bireBirAtamalar}
              bireBirYoklamalar={bireBirYoklamalar}
              ogrenciler={ogrenciler}
            />
          )}

          {yonetimGorunum === 'sinif' && (
            <SinifBazliProgramTablosu programTum={programTum} siniflar={siniflar} />
          )}

          {yonetimGorunum === 'birebir_ogrenciler' && (
            <>
              {/* Tüm kayıtlı öğrenciler değil — sadece o an bire bir dersi
                  (haftalık sabit atama ya da seçili haftadaki tek seferlik)
                  OLAN öğrenciler, aynı veli/öğrenci tarafında kullanılan
                  BireBirDerslerimBolumu görünümüyle (gün gün, kart üstünde
                  öğrenci adı etiketli). Kullanıcı isteğiyle: tek bir öğrenci
                  seçip SADECE seçtiği haftanın (Pazartesi-Pazar) derslerini
                  filtreleyebiliyor (aşağıdaki öğrenci/hafta seçiciler). */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 mb-4 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <label className="text-sm text-gray-500 whitespace-nowrap">Öğrenci:</label>
                  <select
                    value={seciliBireBirOgrenciId}
                    onChange={(e) => setSeciliBireBirOgrenciId(e.target.value)}
                    className="px-2 py-1.5 border border-gray-200 rounded-lg text-sm max-w-[220px]"
                  >
                    <option value="">Tüm bire bir öğrencileri</option>
                    {bireBirOgrenciListesi.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.ad}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBireBirHaftaOfseti((o) => o - 1)}
                    className="px-2 py-1.5 rounded-lg text-sm text-gray-500 hover:bg-gray-100"
                  >
                    ◀
                  </button>
                  <span className="text-sm font-medium text-navy whitespace-nowrap">{bireBirHaftaEtiketi}</span>
                  <button
                    type="button"
                    onClick={() => setBireBirHaftaOfseti((o) => o + 1)}
                    className="px-2 py-1.5 rounded-lg text-sm text-gray-500 hover:bg-gray-100"
                  >
                    ▶
                  </button>
                  {bireBirHaftaOfseti !== 0 && (
                    <button
                      type="button"
                      onClick={() => setBireBirHaftaOfseti(0)}
                      className="text-xs text-gray-400 hover:text-navy underline whitespace-nowrap"
                    >
                      Bu hafta
                    </button>
                  )}
                </div>
                {/* Kullanıcı isteğiyle eklendi: liste görünümünün yanına,
                    öğrencilerin o haftaki programını satır/sütun bir TABLO
                    olarak da gösteren bir seçenek (bkz. bireBirTabloSatirlari). */}
                <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => setBireBirGorunum('liste')}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                      bireBirGorunum === 'liste' ? 'bg-navy text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Liste
                  </button>
                  <button
                    type="button"
                    onClick={() => setBireBirGorunum('tablo')}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                      bireBirGorunum === 'tablo' ? 'bg-navy text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Tablo
                  </button>
                </div>
              </div>

              {(() => {
                const kayitYok = tumBireBirHaftalik.length === 0 && tumBireBirTekSeferlik.length === 0
                return (
                  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 mb-4 text-sm text-gray-600">
                    {seciliBireBirOgrenciAdi ? (
                      <>
                        <strong className="text-navy">{seciliBireBirOgrenciAdi}</strong>'nin {bireBirHaftaEtiketi} haftası
                        {kayitYok ? ' arasında bire bir dersi bulunmuyor.' : ' arasındaki bire bir dersleri aşağıda.'}
                      </>
                    ) : kayitYok ? (
                      <>{bireBirHaftaEtiketi} haftasında hiçbir öğrencinin bire bir dersi yok.</>
                    ) : (
                      <>
                        {bireBirHaftaEtiketi} haftasında <strong className="text-navy">{bireBirOgrenciSayisi}</strong>{' '}
                        öğrencinin bire bir dersi var (tüm kayıtlı öğrenciler değil, sadece bire bir alanlar).
                      </>
                    )}
                  </div>
                )
              })()}

              {tumBireBirHaftalik.length === 0 && tumBireBirTekSeferlik.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                  <p className="text-gray-400">Görüntülenecek bire bir dersi bulunamadı.</p>
                </div>
              ) : bireBirGorunum === 'tablo' ? (
                <BireBirOgrencilerTablosu satirlar={bireBirTabloSatirlari} gunTarihleri={bireBirHaftaGunTarihleri} />
              ) : (
                <BireBirDerslerimBolumu
                  haftalikDersler={tumBireBirHaftalik}
                  tekSeferlikDersler={tumBireBirTekSeferlik}
                  birdenFazlaCocukMu={!seciliBireBirOgrenciId}
                />
              )}
            </>
          )}
        </>
      )}

      {isVeliYaDaOgrenci && veliSekme === 'birebir' && !cocukSecimiGerekli && (
        <BireBirDerslerimBolumu
          // Kullanıcı isteğiyle: Bire Bir listesi de yukarıdaki seçim kutusuna
          // göre TEK çocuğa filtreleniyor — artık tek çocuk gösterildiği için
          // birdenFazlaCocukMu'yu false geçiyoruz, kart başına tekrar eden
          // (artık gereksiz) öğrenci adı etiketi de böylece kalkıyor.
          haftalikDersler={birdenFazlaCocukMu ? bireBirDerslerim.filter((d) => d.ogrenci_id === seciliCocukId) : bireBirDerslerim}
          tekSeferlikDersler={birdenFazlaCocukMu ? tekSeferlikDerslerim.filter((d) => d.ogrenci_id === seciliCocukId) : tekSeferlikDerslerim}
          birdenFazlaCocukMu={false}
        />
      )}

      {loading && <p className="text-gray-400">Yükleniyor...</p>}

      {sinifProgramiGoster && !loading && !cocukSecimiGerekli && kendiProgram.length === 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          <p className="text-gray-400">Görüntülenecek ders programı bulunamadı.</p>
        </div>
      )}

      {/* Haftada başka gün ders(ler)i olsa bile BUGÜN hiç yoksa (ör. Cuma
          günleri ders yoksa) bunu açıkça belirtiyoruz — eskiden o gün sadece
          Liste görünümünden sessizce kayboluyordu, "acaba program mı
          yüklenmedi" diye kafa karıştırıyordu. */}
      {sinifProgramiGoster && !loading && kendiProgram.length > 0 && (gunlereGore[bugunGunNo - 1]?.length ?? 0) === 0 && (
        <div className="mb-4 bg-blue-50 border border-blue-100 text-blue-800 rounded-xl px-4 py-3 text-sm font-medium">
          Bugün ({GUNLER[bugunGunNo]}) dersiniz yoktur.
        </div>
      )}

      {sinifProgramiGoster && !loading && kendiProgram.length > 0 && gorunum === 'tablo' && (
        // overscroll-x-contain: mobil tarayıcılarda bu tablonun YATAY kaydırma
        // alanı olduğunu belirtip, kenara ulaşınca kaydırmanın sayfaya
        // sızmasını (chaining) engelliyoruz. NOT: burada bilerek touch-action'ı
        // "pan-x pan-y" (ikisi de) olarak ayarlıyoruz — sadece "pan-x" (yatay)
        // kullanmak, bu div üzerindeki DİKEY parmak kaydırmayı da devre dışı
        // bırakıyordu (tablo uzayınca kullanıcı üstünde parmağıyla artık
        // sayfayı aşağı kaydıramıyordu). "pan-x pan-y" her iki yönü de tarayıcıya
        // bırakıyor, yatay kayma sorunu da (task #124) hâlâ çözülü kalıyor.
        <div
          className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto overscroll-x-contain"
          style={{ touchAction: 'pan-x pan-y' }}
        >
          <table className="border-collapse text-sm min-w-[900px] w-full">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-navy text-white px-3 py-2.5 text-left font-semibold w-24">Saat</th>
                {GUNLER.slice(1).map((g, i) => {
                  const gunNo = i + 1
                  const buGunMu = gunNo === bugunGunNo
                  return (
                    <th
                      key={gunNo}
                      ref={(el) => {
                        gunRefleri.current[gunNo] = el
                      }}
                      className={`px-3 py-2.5 text-left font-semibold min-w-[150px] border-l border-white/10 ${
                        buGunMu ? 'bg-orange text-white' : 'bg-navy text-white'
                      }`}
                    >
                      {GUNLER_KISA[gunNo]}
                      {buGunMu && <span className="ml-1 text-[9px] font-normal opacity-90">(bugün)</span>}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {saatSatirlari.map((saat, ri) => (
                <tr key={saat} className={ri % 2 ? 'bg-gray-50/60' : ''}>
                  <td className="sticky left-0 z-10 bg-white px-3 py-2 font-bold text-gray-700 whitespace-nowrap border-t border-gray-100 text-xs">
                    {saatGoster(saat)}
                  </td>
                  {GUNLER.slice(1).map((_, i) => {
                    const gun = i + 1
                    const dersler = hucreDersleri(gun, saat)
                    return (
                      <td key={gun} className="px-1.5 py-1.5 align-top border-t border-l border-gray-100">
                        <div className="space-y-1">
                          {dersler.map((d) => {
                            // Aynı hücrede birden fazla ders üst üste dizildiğinde (ör. art
                            // arda birkaç Soru Çözümü seansı) hepsi aynı renkte olduğu için
                            // birbirinden ayırt etmek zorlaşıyordu. Artık türe göre AÇIK/KOYU
                            // ayrı bir renk teması var — sınıf dersi mavi, bire bir tekil ders
                            // amber (koyu), soru çözümü mor — hem daha estetik hem de bir
                            // bakışta hangi türden olduğu anlaşılıyor.
                            const kutuRengi = d.sinif_id
                              ? 'bg-blue-50 border-blue-100'
                              : d._bireBir
                                ? 'bg-amber-100 border-amber-200'
                                : 'bg-purple-50 border-purple-100'
                            const baslikRengi = d.sinif_id ? 'text-navy' : d._bireBir ? 'text-amber-900' : 'text-purple-800'
                            return (
                            <div key={d.id} className={`${kutuRengi} border rounded-lg px-2 py-1 relative group`}>
                              {isYonetici && (
                                <div className="flex items-center justify-end gap-1.5 h-3 mb-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <button
                                    onClick={() => duzenle(d)}
                                    className="text-[10px] text-blue-500 hover:text-blue-700 leading-none"
                                  >
                                    Düzenle
                                  </button>
                                  <button
                                    onClick={() => sil(d.id)}
                                    className="text-[10px] text-red-400 hover:text-red-700 leading-none"
                                  >
                                    Sil
                                  </button>
                                </div>
                              )}
                              {/* Başlıkta önce ders adı, o da yoksa öğretmenin branşı gösterilir —
                                  sınıf adı artık başlık olarak öne çıkmıyor, sadece bilgi amaçlı
                                  silik bir alt satırda (ve başlıkla aynıysa hiç tekrar basılmadan). */}
                              <p className={`font-semibold ${baslikRengi} text-xs leading-tight`}>{d.ders_adi || d.ogretmen_brans || d.sinif_adi}</p>
                              {d.sinif_adi && d.sinif_adi !== (d.ders_adi || d.ogretmen_brans || d.sinif_adi) && (
                                <p className="text-[11px] text-gray-500 leading-tight">{d.sinif_adi}</p>
                              )}
                              {d.ogretmen_adi && <p className="text-[11px] text-gray-400 leading-tight">{d.ogretmen_adi}</p>}
                              {/* Kullanıcı isteğiyle: artık yukarıda TEK bir öğrenci seçiliyken bu
                                  kartların hepsi zaten o öğrenciye ait — her kartın altında adını
                                  tekrar basmak (eskiden birdenFazlaCocukMu true iken burada
                                  gösteriliyordu) gereksiz kalabalık oluyordu, kaldırıldı. */}
                              <p className="text-[10px] font-bold text-gray-500 leading-tight">
                                {saatGoster(d.baslangic_saat)}–{saatGoster(d.bitis_saat)}
                              </p>
                              {isOgretmen && d.sinif_id && (
                                <div className="mt-1 flex items-center gap-1">
                                  {buHaftaYoklamaAlinanlar.has(`${d.id}|${buHaftaGunTarihi(d.gun)}`) && (
                                    <span className="text-[9px] font-semibold bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full shrink-0">
                                      Alındı
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setYoklamaModalDers(d)}
                                    className="flex-1 text-[10px] font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 rounded px-1 py-0.5 transition-colors"
                                  >
                                    Yoklama / Konu
                                  </button>
                                </div>
                              )}
                              {/* Bire bir tekil dersler (sınıf dersi değil, d.sinif_id yok) —
                                  YoklamaKonuModal sınıf yoklamasına özel olduğu için burada
                                  onun yerine basit Geldi/Gelmedi durumu + butonları gösteriliyor. */}
                              {isOgretmen && d._bireBir && (
                                <div className="mt-1 flex items-center gap-1 flex-wrap">
                                  <span
                                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                                      d._durum === 'geldi'
                                        ? 'bg-green-100 text-green-700'
                                        : d._durum === 'gelmedi'
                                          ? 'bg-red-100 text-red-600'
                                          : 'bg-yellow-100 text-yellow-700'
                                    }`}
                                  >
                                    {d._durum === 'geldi' ? 'Geldi' : d._durum === 'gelmedi' ? 'Gelmedi' : 'Bekliyor'}
                                  </span>
                                  {d._durum !== 'geldi' && (
                                    <button
                                      type="button"
                                      onClick={() => bireBirDurumDegistir(d._yoklamaId, d._durum, 'geldi', d.tarih)}
                                      className="text-[9px] font-semibold text-green-700 hover:underline"
                                    >
                                      Geldi
                                    </button>
                                  )}
                                  {d._durum !== 'gelmedi' && (
                                    <button
                                      type="button"
                                      onClick={() => bireBirDurumDegistir(d._yoklamaId, d._durum, 'gelmedi', d.tarih)}
                                      className="text-[9px] font-semibold text-red-600 hover:underline"
                                    >
                                      Gelmedi
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                            )
                          })}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sinifProgramiGoster && !loading && kendiProgram.length > 0 && gorunum === 'liste' && (
        // ÖNEMLİ (kullanıcı geri bildirimi — "tam ekran yapmazsam yazılar
        // kayıyor"): Eskiden burada "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
        // kullanılıyordu. Bu breakpoint'ler TARAYICI PENCERESİNİN genişliğine
        // bakar, her kartın kendi genişliğine DEĞİL. Tarayıcı tam ekranken
        // pencere çok geniş olduğu için 3 sütun olsa bile her kart yeterince
        // genişti. Ama pencere küçültülüp (tam ekrandan çıkılıp) yine de
        // "lg" eşiğinin (1024px) üzerinde kalındığında, tarayıcı yine de 3
        // sütuna bölmeye devam ediyordu — ama bu sefer her kart çok
        // daralıyor, içindeki "11-MF", "AYT - Matematik" gibi yazılar
        // sığmayıp kelime kelime alt satıra kayıyordu.
        // Çözüm: sabit breakpoint yerine CSS Grid'in "auto-fit" özelliğini
        // kullanmak — her kart en az 320px (yazıların rahat sığacağı bir
        // genişlik) alıyor, tarayıcı gerçekte ne kadar yer olduğuna bakıp
        // kaç sütun sığacağına KENDİSİ karar veriyor. Pencere dar ise
        // otomatik olarak 1-2 sütuna iniyor, geniş/tam ekranda 3 (veya daha
        // fazla) sütun oluyor — pencere boyutu ne olursa olsun kartlar asla
        // 320px'den dar olmuyor, yazılar artık kaymıyor.
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
          {gunlereGore.map((dersler, i) => {
            const gunNo = i + 1
            const buGunMu = gunNo === bugunGunNo
            return (
              <div
                key={i}
                ref={(el) => {
                  gunRefleri.current[gunNo] = el
                }}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden scroll-mt-20"
              >
                <div
                  className={`px-4 py-3 font-semibold flex items-center gap-2 ${buGunMu ? 'bg-orange text-white' : 'bg-navy text-white'}`}
                >
                  <span>{GUNLER[gunNo]}</span>
                  {buGunMu && (
                    <span className="text-[10px] font-semibold bg-white/25 px-2 py-0.5 rounded-full">Bugün</span>
                  )}
                </div>
                {/* Eskiden bu günün hiç dersi yoksa kart tamamen gizleniyordu —
                    hangi günün boş olduğu (ör. Cuma) belli olmuyor, "program mı
                    yüklenmedi" diye kafa karıştırıyordu. Artık her gün (boş olsa
                    da) kendi kartıyla görünüyor, boşsa içinde açık bir mesaj var. */}
                {dersler.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-gray-400">Bugüne ait ders bulunmuyor.</p>
                ) : (
                <div className="divide-y divide-gray-50">
                  {dersler.map((d, i) => {
                    // Kullanıcı isteğiyle başlık sırası ROLE GÖRE değişiyor:
                    // - Öğretmen kendi programına baktığında en üstte SINIF adı
                    //   görünsün istiyor (hangi sınıfa girdiğini görmek asıl amaç).
                    // - Veli/öğrenci kendi programına baktığında ise en üstte DERS
                    //   adı, altında sınıf adı görünsün istiyor.
                    // Bu yüzden aşağıda isVeliYaDaOgrenci'ye göre iki ayrı sıralama var.
                    const baslik = d.ders_adi || d.ogretmen_brans || d.sinif_adi
                    const sinifAdiGoster = d.sinif_adi && d.sinif_adi !== baslik
                    // İKİ HATA DÜZELTMESİ (kullanıcı geri bildirimiyle):
                    // 1) Bir önceki denemede bire bir/soru çözümü renkleri (amber/mor)
                    //    YANLIŞLIKLA kaldırılmış, hepsi aynı şeride sokulmuştu — bire bir
                    //    dersler artık sarı görünmüyordu. Bu geri alındı: bire bir/soru
                    //    çözümü YİNE kendi sabit renginde, şeritlemeden etkilenmiyor.
                    // 2) "Site mavisinin silik hali" için kullanılan 'bg-blue-50/60'
                    //    Tailwind'in JENERİK (site markasıyla ilgisiz) açık mavisiydi ve
                    //    %60 opaklıkla neredeyse tamamen beyaza yakın kalıyordu — kullanıcı
                    //    "tamamen beyaz oldu" diye haklı olarak fark etti. Artık gerçek site
                    //    markası mavisi (tailwind.config.js'teki "blue": #2E6DB4) %10
                    //    opaklıkla kullanılıyor ('bg-blue/10') — hem site rengiyle uyumlu
                    //    hem de gözle görülür şekilde ayırt edilebiliyor.
                    // Sadece SINIF DERSİ satırları arasında (art arda aynı renkte kalıp
                    // birbirine karışan asıl şikayet buydu) sırayla mavi/beyaz şeritleniyor.
                    const satirRengi = d.sinif_id
                      ? (i % 2 === 0 ? 'bg-blue/10' : 'bg-white')
                      : d._bireBir
                        ? 'bg-amber-100/70'
                        : 'bg-purple-50/60'
                    const baslikRengi = d.sinif_id ? 'text-gray-800' : d._bireBir ? 'text-amber-900' : 'text-purple-800'
                    return (
                    <div
                      key={d.id}
                      className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${satirRengi}`}
                    >
                      <div className="min-w-0">
                        {isVeliYaDaOgrenci ? (
                          <>
                            {(d.ders_adi || d.ogretmen_brans) && (
                              <p className={`text-base font-bold ${baslikRengi} break-words`}>{d.ders_adi || d.ogretmen_brans}</p>
                            )}
                            {d.sinif_adi && (
                              <p className={`text-sm font-medium ${baslikRengi} break-words`}>{d.sinif_adi}</p>
                            )}
                          </>
                        ) : (
                          <>
                            {d.sinif_adi && (
                              <p className={`text-base font-bold ${baslikRengi} break-words`}>{d.sinif_adi}</p>
                            )}
                            {(d.ders_adi || d.ogretmen_brans) && (
                              <p className={`text-sm font-medium ${baslikRengi} break-words`}>{d.ders_adi || d.ogretmen_brans}</p>
                            )}
                          </>
                        )}
                        {d.ogretmen_adi && (
                          <p className="text-xs text-gray-400">{d.ogretmen_adi}</p>
                        )}
                        {/* Kullanıcı isteğiyle: yukarıdaki seçim kutusuyla artık tek öğrenci
                            gösterildiği için kart başına tekrar eden ad etiketi kaldırıldı. */}
                        <p className="text-sm font-bold text-gray-600">
                          {saatGoster(d.baslangic_saat)} – {saatGoster(d.bitis_saat)}
                        </p>
                      </div>
                      {isYonetici && (
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            onClick={() => duzenle(d)}
                            className="text-xs text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            Düzenle
                          </button>
                          <button
                            onClick={() => sil(d.id)}
                            className="text-xs text-red-500 hover:text-red-700 hover:underline"
                          >
                            Sil
                          </button>
                        </div>
                      )}
                      {isOgretmen && d.sinif_id && (
                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          {buHaftaYoklamaAlinanlar.has(`${d.id}|${buHaftaGunTarihi(d.gun)}`) && (
                            <span className="text-xs font-semibold bg-green-100 text-green-700 px-2 py-1 rounded-full">
                              Alındı
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setYoklamaModalDers(d)}
                            className="text-xs font-semibold text-white bg-blue rounded-lg px-3 py-1.5 hover:bg-navy transition-colors shrink-0"
                          >
                            Yoklama / Konu İşle
                          </button>
                        </div>
                      )}
                      {/* Bire bir tekil dersler — YoklamaKonuModal sınıf yoklamasına özel
                          olduğu için burada basit Geldi/Gelmedi durumu + butonları var. */}
                      {isOgretmen && d._bireBir && (
                        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                          <span
                            className={`text-xs font-semibold px-2 py-1 rounded-full ${
                              d._durum === 'geldi'
                                ? 'bg-green-100 text-green-700'
                                : d._durum === 'gelmedi'
                                  ? 'bg-red-100 text-red-600'
                                  : 'bg-yellow-100 text-yellow-700'
                            }`}
                          >
                            {d._durum === 'geldi' ? 'Geldi' : d._durum === 'gelmedi' ? 'Gelmedi' : 'Bekliyor'}
                          </span>
                          {d._durum !== 'geldi' && (
                            <button
                              type="button"
                              onClick={() => bireBirDurumDegistir(d._yoklamaId, d._durum, 'geldi', d.tarih)}
                              className="text-xs font-semibold text-green-700 hover:underline"
                            >
                              Geldi
                            </button>
                          )}
                          {d._durum !== 'gelmedi' && (
                            <button
                              type="button"
                              onClick={() => bireBirDurumDegistir(d._yoklamaId, d._durum, 'gelmedi', d.tarih)}
                              className="text-xs font-semibold text-red-600 hover:underline"
                            >
                              Gelmedi
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )})}
                </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {yoklamaModalDers && (
        <YoklamaKonuModal
          dersProgramiId={yoklamaModalDers.id}
          sinifId={yoklamaModalDers.sinif_id}
          sinifAdi={yoklamaModalDers.sinif_adi}
          dersAdi={yoklamaModalDers.ders_adi}
          gun={yoklamaModalDers.gun}
          baslangicSaat={yoklamaModalDers.baslangic_saat}
          bitisSaat={yoklamaModalDers.bitis_saat}
          profile={profile}
          onClose={() => setYoklamaModalDers(null)}
          // KULLANICI İSTEĞİ (regresyon düzeltmesi): bu callback önceden hiç
          // bağlanmamıştı — YoklamaKonuModal yoklamayı kaydedince
          // onKaydedildi'yi çağırıyordu ama burada boş kalıyordu, bu yüzden
          // "Alındı" rozeti sayfa yenilenmeden (yeniden veriyiYenile()
          // çalışmadan) hiç görünmüyordu. Artık modal kaydedince o dersi
          // ANINDA buHaftaYoklamaAlinanlar Set'ine ekliyoruz.
          onKaydedildi={(dersProgramiId, tarih) =>
            setBuHaftaYoklamaAlinanlar((s) => new Set(s).add(`${dersProgramiId}|${tarih}`))
          }
        />
      )}
    </div>
  )
}
