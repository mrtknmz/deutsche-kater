-- Deutsch Master v5.2 runtime pedagogy seed.
-- Frozen educational content remains v5.1.
begin;

-- Runtime preferences needed by the adaptive app.
alter table public.study_preferences
  add column if not exists fast_track_enabled boolean not null default true,
  add column if not exists goethe_readiness_target numeric(5,4) not null default 0.7500,
  add column if not exists fsp_region text not null default 'GENERIC_BAEK',
  add column if not exists current_goal text not null default 'GOETHE_B2_THEN_FSP';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='study_preferences_goethe_readiness_target_check'
  ) then
    alter table public.study_preferences
      add constraint study_preferences_goethe_readiness_target_check
      check (goethe_readiness_target between 0.6000 and 1.0000);
  end if;
end $$;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,1,1,'retrieval',null,'Kısa kural/biçim geri çağırma; cevaba bakmadan.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,2,3,'contrast',null,'Karıştırılan komşu yapı ile minimal contrast.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,3,7,'production',null,'Yeni sözcüklerle kontrollü/serbest üretim.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,4,14,'contrast_production',null,'Contrast + kısa üretim.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,5,30,'transfer',null,'Yeni bağlamda transfer.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,6,60,'delayed_mastery',null,'Gecikmeli mastery yeniden kontrolü.'
from public.review_profiles rp where rp.code='R-GRAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,1,1,'active_recall',null,'DE üretim yönünde aktif recall.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,2,3,'collocation',null,'Artikel/biçim + kollokasyon.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,3,7,'sentence_production',null,'Bağlamlı cümle üretimi.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,4,14,'context_recall',null,'Yeni bağlam/boşlukta recall.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,5,30,'transfer',null,'Yeni bağlamda aktif transfer.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,6,60,'delayed_mastery',null,'Gecikmeli lexical mastery.'
from public.review_profiles rp where rp.code='R-LEX'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,1,1,'feedback_retry',null,'Feedback sonrası aynı beceri hedefini yeniden uygula.'
from public.review_profiles rp where rp.code='R-SKILL'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,2,7,'new_task',null,'Aynı beceriyi yeni içerikte uygula.'
from public.review_profiles rp where rp.code='R-SKILL'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,3,14,'transfer',null,'Yeni görev türü/bağlamına transfer.'
from public.review_profiles rp where rp.code='R-SKILL'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,4,30,'delayed_retest',null,'Gecikmeli yeni görev.'
from public.review_profiles rp where rp.code='R-SKILL'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,1,3,'timed_mini',null,'Zamanlı mini görev + hata analizi.'
from public.review_profiles rp where rp.code='R-EXAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,2,10,'error_retest',null,'Önceki hata tiplerini hedefleyen yeni görev.'
from public.review_profiles rp where rp.code='R-EXAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,3,21,'timed_task',null,'Yeni tam/zamanlı bölüm görevi.'
from public.review_profiles rp where rp.code='R-EXAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,4,45,'full_retest',null,'Gecikmeli sınav transferi.'
from public.review_profiles rp where rp.code='R-EXAM'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,1,1,'register_recall',null,'Patientensprache ↔ Fachsprache recall.'
from public.review_profiles rp where rp.code='R-FSP'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,2,3,'roleplay',null,'Yeni mikro rol-play.'
from public.review_profiles rp where rp.code='R-FSP'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,3,7,'documentation',null,'Aynı iletişim hedefini dokümantasyona taşı.'
from public.review_profiles rp where rp.code='R-FSP'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,4,14,'handover',null,'Arzt-Arzt aktarımına taşı.'
from public.review_profiles rp where rp.code='R-FSP'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.review_profile_steps(
  review_profile_id,step_no,day_offset,activity_mode,min_mastery_to_skip,notes
)
select rp.id,5,30,'new_case',null,'Yeni sentetik vakada bütünleşik retest.'
from public.review_profiles rp where rp.code='R-FSP'
on conflict(review_profile_id,step_no) do update
set day_offset=excluded.day_offset,activity_mode=excluded.activity_mode,
    min_mastery_to_skip=excluded.min_mastery_to_skip,notes=excluded.notes;

insert into public.error_types(code,label,description,parent_id)
values ('FORM','Form / Grammatik','Biçimsel gramer ve sözdizimi hataları.',null)
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=null;

insert into public.error_types(code,label,description,parent_id)
values ('LEXIS','Lexik / Kollokation','Kelime seçimi, kollokasyon ve reksiyon hataları.',null)
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=null;

insert into public.error_types(code,label,description,parent_id)
values ('SKILL','Fertigkeit / Aufgabe','Okuma-dinleme-yazma-konuşma süreç ve görev hataları.',null)
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=null;

insert into public.error_types(code,label,description,parent_id)
values ('EXAM','Prüfung','Goethe zaman/görev stratejisi hataları.',null)
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=null;

insert into public.error_types(code,label,description,parent_id)
values ('FSP','FSP / Register','Tıbbi iletişim, register, bilgi aktarımı hataları.',null)
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=null;

insert into public.error_types(code,label,description,parent_id)
select 'VERB_POSITION','Verbposition','Finite fiil / Satzklammer / Nebensatz konumu.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'WORD_ORDER','Wortstellung','Mittelfeld, nesne/öge sırası veya bilgi yapısı.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'CASE','Kasus','Nominativ/Akkusativ/Dativ/Genitiv seçimi.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'ARTICLE_GENDER','Artikel/Genus','Artikel veya Genus/Plural lexical hatası.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'ADJECTIVE_ENDING','Adjektivdeklination','Sıfat çekim eki hatası.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'VERB_INFLECTION','Verbflexion','Kişi/zaman/Partizip/yardımcı fiil biçimi.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'PREPOSITION_RECTION','Präposition/Rektion','Yanlış edat veya yanlış Kasus yönetimi.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'CONNECTOR_LOGIC','Konnektorlogik','Anlam ilişkisine uymayan bağlaç veya yanlış bağlaç yapısı.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'NEGATION','Negation','nicht/kein veya fokus negasyonu hatası.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'ORTHOGRAPHY','Orthografie','Büyük harf, ss/ß, yazım hatası.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'PUNCTUATION','Zeichensetzung','Noktalama/virgül hatası.',p.id from public.error_types p where p.code='FORM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'VOCAB_CHOICE','Wortwahl','Bağlama uymayan veya fazla genel sözcük seçimi.',p.id from public.error_types p where p.code='LEXIS'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'COLLOCATION','Kollokation','Doğal olmayan sözcük birlikteliği/Nomen-Verb-Verbindung.',p.id from public.error_types p where p.code='LEXIS'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'WORD_FORMATION','Wortbildung','Türetme/Wortfamilie biçim hatası.',p.id from public.error_types p where p.code='LEXIS'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'REGISTER_GENERAL','Register','Resmiyet/bağlama uygunluk hatası.',p.id from public.error_types p where p.code='LEXIS'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'READING_EVIDENCE','Lesebeleg','Cevabı metin kanıtıyla eşleyememe/paraphrase hatası.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'LISTENING_DETAIL','Hördetail','Selektif ayrıntı/paraphrase/tutum kaçırma.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'TASK_FULFILLMENT','Aufgabenerfüllung','Görev noktasını eksik veya yanlış gerçekleştirme.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'COHESION','Kohäsion','Bağlantı/referans/paragraf bütünlüğü problemi.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'FLUENCY','Flüssigkeit','Konuşma akışı/duraklama/onarım problemi.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'PRONUNCIATION','Aussprache','Ses, vurgu, sayı/doz veya anlaşılırlık problemi.',p.id from public.error_types p where p.code='SKILL'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'EXAM_TIME','Zeitmanagement','Sınav süresini yanlış dağıtma.',p.id from public.error_types p where p.code='EXAM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'EXAM_DISTRACTOR','Distraktor','Distraktör/kanıt hatası veya erken seçim.',p.id from public.error_types p where p.code='EXAM'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'MEDICAL_TERMINOLOGY','Medizinische Terminologie','Hasta dili ↔ Fachsprache eşleme hatası.',p.id from public.error_types p where p.code='FSP'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'PATIENT_FRIENDLY_LANGUAGE','Patientengerechte Sprache','Hastaya gereksiz jargon veya anlaşılmaz açıklama.',p.id from public.error_types p where p.code='FSP'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'DOCUMENTATION','Dokumentation','Tıbbi dokümantasyon dili/yapısı hatası.',p.id from public.error_types p where p.code='FSP'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'INFORMATION_LOSS','Informationsverlust','İstasyonlar/registerlar arası kritik bilgi kaybı.',p.id from public.error_types p where p.code='FSP'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

insert into public.error_types(code,label,description,parent_id)
select 'CLINICAL_REGISTER','Medizinisches Register','Hasta/meslektaş registerını karıştırma.',p.id from public.error_types p where p.code='FSP'
on conflict(code) do update set label=excluded.label,description=excluded.description,parent_id=excluded.parent_id;

delete from public.objective_bundle_types obt
using public.learning_objectives lo
where obt.objective_id=lo.id;

with desired(topic_code,bundle_code) as (
  values
  ('A1-AUS-001','AUSSPRACHE'),
  ('A1-AUS-002','AUSSPRACHE'),
  ('A1-AUS-003','AUSSPRACHE'),
  ('A1-AUS-004','AUSSPRACHE'),
  ('A1-AUS-005','AUSSPRACHE'),
  ('A1-AUS-006','AUSSPRACHE'),
  ('A1-AUS-007','AUSSPRACHE'),
  ('A1-AUS-008','AUSSPRACHE'),
  ('A1-SAT-001','GRAMMAR'),
  ('A1-SAT-002','GRAMMAR'),
  ('A1-SAT-003','GRAMMAR'),
  ('A1-SAT-004','GRAMMAR'),
  ('A1-SAT-005','GRAMMAR'),
  ('A1-SAT-006','GRAMMAR'),
  ('A1-SAT-007','GRAMMAR'),
  ('A1-SAT-008','GRAMMAR'),
  ('A1-VER-001','GRAMMAR'),
  ('A1-VER-002','GRAMMAR'),
  ('A1-VER-003','GRAMMAR'),
  ('A1-VER-004','GRAMMAR'),
  ('A1-VER-005','GRAMMAR'),
  ('A1-VER-006','GRAMMAR'),
  ('A1-VER-007','GRAMMAR'),
  ('A1-VER-008','GRAMMAR'),
  ('A1-NOM-001','LEXICON'),
  ('A1-NOM-002','LEXICON'),
  ('A1-NOM-003','LEXICON'),
  ('A1-NOM-004','LEXICON'),
  ('A1-NOM-005','LEXICON'),
  ('A1-NOM-006','LEXICON'),
  ('A1-NOM-007','LEXICON'),
  ('A1-NOM-008','LEXICON'),
  ('A1-KAS-001','GRAMMAR'),
  ('A1-KAS-002','GRAMMAR'),
  ('A1-KAS-003','GRAMMAR'),
  ('A1-KAS-004','GRAMMAR'),
  ('A1-KAS-005','GRAMMAR'),
  ('A1-KAS-006','GRAMMAR'),
  ('A1-KAS-007','GRAMMAR'),
  ('A1-KAS-008','GRAMMAR'),
  ('A1-PRA-001','GRAMMAR'),
  ('A1-PRA-002','GRAMMAR'),
  ('A1-PRA-003','GRAMMAR'),
  ('A1-PRA-004','GRAMMAR'),
  ('A1-PRA-005','GRAMMAR'),
  ('A1-PRA-006','GRAMMAR'),
  ('A1-KOM-001','KOMMUNIKATION_MEDIATION'),
  ('A1-KOM-002','KOMMUNIKATION_MEDIATION'),
  ('A1-KOM-003','KOMMUNIKATION_MEDIATION'),
  ('A1-KOM-004','KOMMUNIKATION_MEDIATION'),
  ('A1-KOM-005','KOMMUNIKATION_MEDIATION'),
  ('A1-KOM-006','KOMMUNIKATION_MEDIATION'),
  ('A2-ZEI-001','GRAMMAR'),
  ('A2-ZEI-002','GRAMMAR'),
  ('A2-ZEI-003','GRAMMAR'),
  ('A2-ZEI-004','GRAMMAR'),
  ('A2-ZEI-005','GRAMMAR'),
  ('A2-ZEI-006','GRAMMAR'),
  ('A2-KAS-001','GRAMMAR'),
  ('A2-KAS-002','GRAMMAR'),
  ('A2-KAS-003','GRAMMAR'),
  ('A2-KAS-004','GRAMMAR'),
  ('A2-KAS-005','GRAMMAR'),
  ('A2-KAS-006','GRAMMAR'),
  ('A2-ADJ-001','GRAMMAR'),
  ('A2-ADJ-002','GRAMMAR'),
  ('A2-ADJ-003','GRAMMAR'),
  ('A2-ADJ-004','GRAMMAR'),
  ('A2-ADJ-005','GRAMMAR'),
  ('A2-ADJ-006','GRAMMAR'),
  ('A2-NS-001','GRAMMAR'),
  ('A2-NS-002','GRAMMAR'),
  ('A2-NS-003','GRAMMAR'),
  ('A2-NS-004','GRAMMAR'),
  ('A2-NS-005','GRAMMAR'),
  ('A2-NS-006','GRAMMAR'),
  ('A2-NS-007','GRAMMAR'),
  ('A2-NS-008','GRAMMAR'),
  ('A2-PRO-001','GRAMMAR'),
  ('A2-PRO-002','GRAMMAR'),
  ('A2-PRO-003','GRAMMAR'),
  ('A2-PRO-004','GRAMMAR'),
  ('A2-PRO-005','GRAMMAR'),
  ('A2-PRA-001','GRAMMAR'),
  ('A2-PRA-002','GRAMMAR'),
  ('A2-PRA-003','GRAMMAR'),
  ('A2-PRA-004','GRAMMAR'),
  ('A2-PRA-005','GRAMMAR'),
  ('A2-PRA-006','GRAMMAR'),
  ('A2-VPR-001','LEXICON'),
  ('A2-VPR-002','LEXICON'),
  ('A2-VPR-003','LEXICON'),
  ('A2-VPR-004','LEXICON'),
  ('A2-VPR-005','LEXICON'),
  ('A2-WOR-001','LEXICON'),
  ('A2-WOR-002','LEXICON'),
  ('A2-WOR-003','LEXICON'),
  ('A2-WOR-004','LEXICON'),
  ('A2-WOR-005','LEXICON'),
  ('A2-SKI-001','LESEN'),
  ('A2-SKI-002','HOEREN'),
  ('A2-SKI-003','HOEREN'),
  ('A2-SKI-004','HOEREN'),
  ('A2-SKI-005','SCHREIBEN'),
  ('A2-SKI-006','SCHREIBEN'),
  ('A2-SKI-007','KOMMUNIKATION_MEDIATION'),
  ('A2-SKI-008','SPRECHEN'),
  ('A2-SKI-009','SPRECHEN'),
  ('A2-SKI-010','SPRECHEN'),
  ('A2-SKI-011','SPRECHEN'),
  ('B1-SAT-001','GRAMMAR'),
  ('B1-SAT-002','GRAMMAR'),
  ('B1-SAT-003','GRAMMAR'),
  ('B1-SAT-004','GRAMMAR'),
  ('B1-SAT-005','GRAMMAR'),
  ('B1-SAT-006','GRAMMAR'),
  ('B1-SAT-007','GRAMMAR'),
  ('B1-SAT-008','GRAMMAR'),
  ('B1-SAT-009','GRAMMAR'),
  ('B1-SAT-010','GRAMMAR'),
  ('B1-PAS-001','GRAMMAR'),
  ('B1-PAS-002','GRAMMAR'),
  ('B1-PAS-003','GRAMMAR'),
  ('B1-PAS-004','GRAMMAR'),
  ('B1-PAS-005','GRAMMAR'),
  ('B1-PAS-006','GRAMMAR'),
  ('B1-PAS-007','GRAMMAR'),
  ('B1-PAS-008','GRAMMAR'),
  ('B1-KII-001','GRAMMAR'),
  ('B1-KII-002','GRAMMAR'),
  ('B1-KII-003','GRAMMAR'),
  ('B1-KII-004','GRAMMAR'),
  ('B1-KII-005','GRAMMAR'),
  ('B1-KII-006','GRAMMAR'),
  ('B1-KII-007','GRAMMAR'),
  ('B1-KII-008','GRAMMAR'),
  ('B1-ZEI-001','GRAMMAR'),
  ('B1-ZEI-002','GRAMMAR'),
  ('B1-ZEI-003','GRAMMAR'),
  ('B1-ZEI-004','GRAMMAR'),
  ('B1-ZEI-005','GRAMMAR'),
  ('B1-ZEI-006','GRAMMAR'),
  ('B1-ADJ-001','GRAMMAR'),
  ('B1-ADJ-002','GRAMMAR'),
  ('B1-ADJ-003','GRAMMAR'),
  ('B1-ADJ-004','GRAMMAR'),
  ('B1-ADJ-005','GRAMMAR'),
  ('B1-PRA-001','GRAMMAR'),
  ('B1-PRA-002','GRAMMAR'),
  ('B1-PRA-003','GRAMMAR'),
  ('B1-PRA-004','GRAMMAR'),
  ('B1-PRA-005','GRAMMAR'),
  ('B1-KOL-001','LEXICON'),
  ('B1-KOL-002','LEXICON'),
  ('B1-KOL-003','LEXICON'),
  ('B1-KOL-004','LEXICON'),
  ('B1-KOL-005','LEXICON'),
  ('B1-KOL-006','LEXICON'),
  ('B1-KOL-007','LEXICON'),
  ('B1-KOL-008','LEXICON'),
  ('B1-KOH-001','GRAMMAR'),
  ('B1-KOH-002','GRAMMAR'),
  ('B1-KOH-003','GRAMMAR'),
  ('B1-KOH-004','GRAMMAR'),
  ('B1-KOH-005','GRAMMAR'),
  ('B1-KOH-006','GRAMMAR'),
  ('B1-KOH-007','GRAMMAR'),
  ('B1-KOH-008','GRAMMAR'),
  ('B1-SKI-001','LESEN'),
  ('B1-SKI-002','LESEN'),
  ('B1-SKI-003','LESEN'),
  ('B1-SKI-004','HOEREN'),
  ('B1-SKI-005','HOEREN'),
  ('B1-SKI-006','SCHREIBEN'),
  ('B1-SKI-007','SCHREIBEN'),
  ('B1-SKI-008','SCHREIBEN'),
  ('B1-SKI-009','SPRECHEN'),
  ('B1-SKI-010','SPRECHEN'),
  ('B1-SKI-011','SPRECHEN'),
  ('B1-SKI-012','SPRECHEN'),
  ('B1-SKI-013','LESEN'),
  ('B1-SKI-014','KOMMUNIKATION_MEDIATION'),
  ('B21-MIT-001','GRAMMAR'),
  ('B21-MIT-002','GRAMMAR'),
  ('B21-MIT-003','GRAMMAR'),
  ('B21-MIT-004','GRAMMAR'),
  ('B21-MIT-005','GRAMMAR'),
  ('B21-MIT-006','GRAMMAR'),
  ('B21-KON-001','GRAMMAR'),
  ('B21-KON-002','GRAMMAR'),
  ('B21-KON-003','GRAMMAR'),
  ('B21-KON-004','GRAMMAR'),
  ('B21-KON-005','GRAMMAR'),
  ('B21-KON-006','GRAMMAR'),
  ('B21-PAR-001','GRAMMAR'),
  ('B21-PAR-002','GRAMMAR'),
  ('B21-PAR-003','GRAMMAR'),
  ('B21-PAR-004','GRAMMAR'),
  ('B21-PAR-005','GRAMMAR'),
  ('B21-PAR-006','GRAMMAR'),
  ('B21-PAS-001','GRAMMAR'),
  ('B21-PAS-002','GRAMMAR'),
  ('B21-PAS-003','GRAMMAR'),
  ('B21-PAS-004','GRAMMAR'),
  ('B21-PAS-005','GRAMMAR'),
  ('B21-PAS-006','GRAMMAR'),
  ('B21-VERW-001','LESEN'),
  ('B21-VERW-002','LESEN'),
  ('B21-VERW-003','LESEN'),
  ('B21-VERW-004','LESEN'),
  ('B21-VERW-005','LESEN'),
  ('B21-INF-001','GRAMMAR'),
  ('B21-INF-002','GRAMMAR'),
  ('B21-INF-003','GRAMMAR'),
  ('B21-INF-004','GRAMMAR'),
  ('B21-INF-005','GRAMMAR'),
  ('B21-INF-006','GRAMMAR'),
  ('B21-TEM-001','GRAMMAR'),
  ('B21-TEM-002','GRAMMAR'),
  ('B21-TEM-003','GRAMMAR'),
  ('B21-TEM-004','GRAMMAR'),
  ('B21-TEM-005','GRAMMAR'),
  ('B21-TEM-006','GRAMMAR'),
  ('B21-LAS-001','GRAMMAR'),
  ('B21-LAS-002','GRAMMAR'),
  ('B21-LAS-003','GRAMMAR'),
  ('B21-LAS-004','GRAMMAR'),
  ('B21-LAS-005','GRAMMAR'),
  ('B21-FUT-001','GRAMMAR'),
  ('B21-FUT-002','GRAMMAR'),
  ('B21-FUT-003','GRAMMAR'),
  ('B21-FUT-004','GRAMMAR'),
  ('B21-IRR-001','GRAMMAR'),
  ('B21-IRR-002','GRAMMAR'),
  ('B21-IRR-003','GRAMMAR'),
  ('B21-IRR-004','GRAMMAR'),
  ('B21-IRR-005','GRAMMAR'),
  ('B21-IRR-006','GRAMMAR'),
  ('B21-REG-001','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-002','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-003','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-004','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-005','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-006','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-007','KOMMUNIKATION_MEDIATION'),
  ('B21-REG-008','KOMMUNIKATION_MEDIATION'),
  ('GOE-LES-001','GOETHE'),
  ('GOE-LES-002','GOETHE'),
  ('GOE-LES-003','GOETHE'),
  ('GOE-LES-004','GOETHE'),
  ('GOE-LES-005','GOETHE'),
  ('GOE-LES-006','GOETHE'),
  ('GOE-LES-007','GOETHE'),
  ('GOE-LES-008','GOETHE'),
  ('GOE-LES-009','GOETHE'),
  ('GOE-HOR-001','GOETHE'),
  ('GOE-HOR-002','GOETHE'),
  ('GOE-HOR-003','GOETHE'),
  ('GOE-HOR-004','GOETHE'),
  ('GOE-HOR-005','GOETHE'),
  ('GOE-HOR-006','GOETHE'),
  ('GOE-HOR-007','GOETHE'),
  ('GOE-SCH-001','GOETHE'),
  ('GOE-SCH-002','GOETHE'),
  ('GOE-SCH-003','GOETHE'),
  ('GOE-SCH-004','GOETHE'),
  ('GOE-SCH-005','GOETHE'),
  ('GOE-SCH-006','GOETHE'),
  ('GOE-SCH-007','GOETHE'),
  ('GOE-SCH-008','GOETHE'),
  ('GOE-SCH-009','GOETHE'),
  ('GOE-SCH-010','GOETHE'),
  ('GOE-SPR-001','GOETHE'),
  ('GOE-SPR-002','GOETHE'),
  ('GOE-SPR-003','GOETHE'),
  ('GOE-SPR-004','GOETHE'),
  ('GOE-SPR-005','GOETHE'),
  ('GOE-SPR-006','GOETHE'),
  ('GOE-SPR-007','GOETHE'),
  ('GOE-SPR-008','GOETHE'),
  ('GOE-EXM-001','GOETHE'),
  ('GOE-EXM-002','GOETHE'),
  ('FSP-LEX-001','FSP'),
  ('FSP-LEX-002','FSP'),
  ('FSP-LEX-003','FSP'),
  ('FSP-LEX-004','FSP'),
  ('FSP-LEX-005','FSP'),
  ('FSP-ANA-001','FSP'),
  ('FSP-ANA-002','FSP'),
  ('FSP-ANA-003','FSP'),
  ('FSP-ANA-004','FSP'),
  ('FSP-ANA-005','FSP'),
  ('FSP-ANA-006','FSP'),
  ('FSP-PAT-001','FSP'),
  ('FSP-PAT-002','FSP'),
  ('FSP-PAT-003','FSP'),
  ('FSP-PAT-004','FSP'),
  ('FSP-PAT-005','FSP'),
  ('FSP-DOK-001','FSP'),
  ('FSP-DOK-002','FSP'),
  ('FSP-DOK-003','FSP'),
  ('FSP-DOK-004','FSP'),
  ('FSP-AAA-001','FSP'),
  ('FSP-AAA-002','FSP'),
  ('FSP-AAA-003','FSP'),
  ('FSP-AAA-004','FSP'),
  ('FSP-AUS-001','FSP'),
  ('FSP-AUS-002','FSP'),
  ('FSP-SIM-001','FSP'),
  ('FSP-SIM-002','FSP')
)
insert into public.objective_bundle_types(objective_id,bundle_type_id,is_primary)
select lo.id,bt.id,true
from desired d
join public.learning_objectives lo on lo.topic_code=d.topic_code
join public.content_bundle_types bt on bt.code=d.bundle_code
on conflict(objective_id,bundle_type_id) do update set is_primary=true;

delete from public.objective_review_profiles orp
using public.learning_objectives lo
where orp.objective_id=lo.id;

insert into public.objective_review_profiles(objective_id,review_profile_id,is_primary)
select obt.objective_id,bt.review_profile_id,true
from public.objective_bundle_types obt
join public.content_bundle_types bt on bt.id=obt.bundle_type_id
where obt.is_primary and bt.review_profile_id is not null
on conflict(objective_id,review_profile_id) do update set is_primary=true;

insert into public.assessment_systems(code,name,description,official_url,version_label)
values
('GOETHE_B2','Goethe-Zertifikat B2',
 'Official module blueprint; Deutsch Master tasks are original practice materials.',
 'https://www.goethe.de/de/spr/prf/ueb/pb2.html','verified-2026-09-10'),
('FSP_GENERIC','Fachsprachprüfung - generic BAeK bridge',
 'Generic practice framework only; exact procedures vary by Landesärztekammer.',
 'https://www.bundesaerztekammer.de/fileadmin/user_upload/BAEK/Themen/Internationales/Orientierungshilfe_mit_Fachglossar_DE_220302.pdf',
 'generic-BAeK')
on conflict(code) do update
set name=excluded.name,description=excluded.description,official_url=excluded.official_url,
    version_label=excluded.version_label;

insert into public.assessment_sections(
  assessment_system_id,code,name,section_order,duration_minutes,passing_score_percent,description
)
select s.id,v.code,v.name,v.ord,v.minutes,v.pass,v.description
from public.assessment_systems s
join (values
 ('GOETHE_B2','LESEN','Lesen',1,65,60.00,'Official module; practice readiness target is deliberately higher than pass threshold.'),
 ('GOETHE_B2','HOEREN','Hören',2,40,60.00,'Official module; duration is approximately 40 minutes.'),
 ('GOETHE_B2','SCHREIBEN','Schreiben',3,75,60.00,'Official module.'),
 ('GOETHE_B2','SPRECHEN','Sprechen',4,15,60.00,'Official module; speaking duration is approximately 15 minutes.'),
 ('FSP_GENERIC','ARZT_PATIENT','Arzt-Patientengespräch',1,20,null,'Generic BAeK practice framework; exact local procedure may differ.'),
 ('FSP_GENERIC','ARZT_ARZT','Arzt-Arzt-Gespräch',2,20,null,'Generic BAeK practice framework; exact local procedure may differ.'),
 ('FSP_GENERIC','DOKUMENTATION','Schriftliche Dokumentation',3,20,null,'Generic BAeK practice framework; exact local procedure may differ.')
) as v(system_code,code,name,ord,minutes,pass,description)
  on v.system_code=s.code
on conflict(assessment_system_id,code) do update
set name=excluded.name,section_order=excluded.section_order,duration_minutes=excluded.duration_minutes,
    passing_score_percent=excluded.passing_score_percent,description=excluded.description;

delete from public.objective_assessment_sections oas
using public.learning_objectives lo
where oas.objective_id=lo.id
  and (lo.topic_code like 'GOE-%' or lo.topic_code like 'FSP-%');

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-006'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-007'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-008'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-LES-009'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-006'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-HOR-007'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-006'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-007'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-008'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-009'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SCH-010'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-006'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-007'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-SPR-008'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='LESEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='HOEREN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SCHREIBEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.250
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='SPRECHEN'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='GOETHE_B2'
where lo.topic_code='GOE-EXM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-LEX-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-ANA-006'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-PAT-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-PAT-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-PAT-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-PAT-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-PAT-005'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-DOK-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-DOK-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-DOK-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-DOK-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AAA-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AAA-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AAA-003'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,1.000
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AAA-004'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-AUS-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-001'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_PATIENT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='ARZT_ARZT'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.objective_assessment_sections(objective_id,assessment_section_id,relevance_weight)
select lo.id,asec.id,0.333
from public.learning_objectives lo
join public.assessment_sections asec on asec.code='DOKUMENTATION'
join public.assessment_systems sys on sys.id=asec.assessment_system_id and sys.code='FSP_GENERIC'
where lo.topic_code='FSP-SIM-002'
on conflict(objective_id,assessment_section_id) do update set relevance_weight=excluded.relevance_weight;

insert into public.rubrics(code,name,assessment_section_id,description,max_score,version)
select 'DM_GOETHE_SCHREIBEN_READINESS','Deutsch Master Goethe Schreiben readiness',asec.id,
       'Internal Deutsch Master readiness rubric; not claimed as the official scoring sheet.',
       100,2
from public.assessment_sections asec
join public.assessment_systems sys on sys.id=asec.assessment_system_id
where sys.code='GOETHE_B2' and asec.code='SCHREIBEN'
on conflict(code) do update
set name=excluded.name,assessment_section_id=excluded.assessment_section_id,
    description=excluded.description,max_score=excluded.max_score,version=2;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'TASK','Aufgabenerfüllung',1,25,'All task points completed appropriately.'
from public.rubrics r where r.code='DM_GOETHE_SCHREIBEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'COH','Kohärenz',2,25,'Logical structure and cohesive linking.'
from public.rubrics r where r.code='DM_GOETHE_SCHREIBEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'LEX','Wortschatz/Register',3,25,'Range, precision, collocation and register.'
from public.rubrics r where r.code='DM_GOETHE_SCHREIBEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'GRAM','Strukturen/Genauigkeit',4,25,'Range and control of grammar/orthography.'
from public.rubrics r where r.code='DM_GOETHE_SCHREIBEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubrics(code,name,assessment_section_id,description,max_score,version)
select 'DM_GOETHE_SPRECHEN_READINESS','Deutsch Master Goethe Sprechen readiness',asec.id,
       'Internal Deutsch Master readiness rubric; not claimed as the official scoring sheet.',
       100,2
from public.assessment_sections asec
join public.assessment_systems sys on sys.id=asec.assessment_system_id
where sys.code='GOETHE_B2' and asec.code='SPRECHEN'
on conflict(code) do update
set name=excluded.name,assessment_section_id=excluded.assessment_section_id,
    description=excluded.description,max_score=excluded.max_score,version=2;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'TASKINT','Aufgabe/Interaktion',1,25,'Task fulfilment and partner interaction.'
from public.rubrics r where r.code='DM_GOETHE_SPRECHEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'FLU','Kohärenz/Flüssigkeit',2,25,'Structured, intelligible and sustainable speech.'
from public.rubrics r where r.code='DM_GOETHE_SPRECHEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'LEX','Wortschatz/Register',3,25,'Range, precision and appropriate register.'
from public.rubrics r where r.code='DM_GOETHE_SPRECHEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'GRAMPRON','Strukturen/Aussprache',4,25,'Grammar range/control and intelligible pronunciation.'
from public.rubrics r where r.code='DM_GOETHE_SPRECHEN_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubrics(code,name,assessment_section_id,description,max_score,version)
select 'DM_FSP_PATIENT_READINESS','Deutsch Master FSP patient readiness',asec.id,
       'Internal Deutsch Master readiness rubric; not claimed as the official scoring sheet.',
       8,2
from public.assessment_sections asec
join public.assessment_systems sys on sys.id=asec.assessment_system_id
where sys.code='FSP_GENERIC' and asec.code='ARZT_PATIENT'
on conflict(code) do update
set name=excluded.name,assessment_section_id=excluded.assessment_section_id,
    description=excluded.description,max_score=excluded.max_score,version=2;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'INFO','Informationsvollständigkeit',1,2,'Relevant information gathered/preserved.'
from public.rubrics r where r.code='DM_FSP_PATIENT_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'REG','Patientengerechte Sprache',2,2,'Appropriate patient-friendly register.'
from public.rubrics r where r.code='DM_FSP_PATIENT_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'STR','Struktur/Gesprächsführung',3,2,'Clear structure and interaction control.'
from public.rubrics r where r.code='DM_FSP_PATIENT_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'LANG','Sprachliche Genauigkeit',4,2,'Language remains intelligible and professionally appropriate.'
from public.rubrics r where r.code='DM_FSP_PATIENT_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubrics(code,name,assessment_section_id,description,max_score,version)
select 'DM_FSP_DOK_READINESS','Deutsch Master FSP documentation readiness',asec.id,
       'Internal Deutsch Master readiness rubric; not claimed as the official scoring sheet.',
       8,2
from public.assessment_sections asec
join public.assessment_systems sys on sys.id=asec.assessment_system_id
where sys.code='FSP_GENERIC' and asec.code='DOKUMENTATION'
on conflict(code) do update
set name=excluded.name,assessment_section_id=excluded.assessment_section_id,
    description=excluded.description,max_score=excluded.max_score,version=2;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'INFO','Informationsvollständigkeit',1,2,'Relevant facts preserved without invention.'
from public.rubrics r where r.code='DM_FSP_DOK_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'REG','Medizinisches Register',2,2,'Appropriate concise medical register.'
from public.rubrics r where r.code='DM_FSP_DOK_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'STR','Struktur/Kohärenz',3,2,'Clear standard organization.'
from public.rubrics r where r.code='DM_FSP_DOK_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'LANG','Sprachliche Genauigkeit',4,2,'Accurate and unambiguous language.'
from public.rubrics r where r.code='DM_FSP_DOK_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubrics(code,name,assessment_section_id,description,max_score,version)
select 'DM_FSP_HANDOVER_READINESS','Deutsch Master FSP handover readiness',asec.id,
       'Internal Deutsch Master readiness rubric; not claimed as the official scoring sheet.',
       8,2
from public.assessment_sections asec
join public.assessment_systems sys on sys.id=asec.assessment_system_id
where sys.code='FSP_GENERIC' and asec.code='ARZT_ARZT'
on conflict(code) do update
set name=excluded.name,assessment_section_id=excluded.assessment_section_id,
    description=excluded.description,max_score=excluded.max_score,version=2;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'INFO','Informationsvollständigkeit',1,2,'Prioritized case facts preserved.'
from public.rubrics r where r.code='DM_FSP_HANDOVER_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'REG','Fachsprache/Register',2,2,'Appropriate colleague-facing medical language.'
from public.rubrics r where r.code='DM_FSP_HANDOVER_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'STR','Struktur/Priorisierung',3,2,'Concise problem representation and plan.'
from public.rubrics r where r.code='DM_FSP_HANDOVER_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

insert into public.rubric_criteria(rubric_id,code,name,criterion_order,max_score,description)
select r.id,'LANG','Sprachliche Genauigkeit',4,2,'Clear and professionally intelligible language.'
from public.rubrics r where r.code='DM_FSP_HANDOVER_READINESS'
on conflict(rubric_id,code) do update
set name=excluded.name,criterion_order=excluded.criterion_order,
    max_score=excluded.max_score,description=excluded.description;

commit;
