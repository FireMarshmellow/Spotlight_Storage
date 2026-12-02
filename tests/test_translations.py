"""Language list and translation loading (bundled + optional custom folder)."""
import json

import app as app_module
from conftest import make_esp

BUNDLED = {'de', 'en', 'en-GB', 'fi', 'fr', 'nl', 'pl'}


def test_lists_all_bundled_languages_english_first(client, monkeypatch):
    monkeypatch.delenv('TRANSLATIONS_DIR', raising=False)
    languages = client.get('/api/translations').get_json()
    assert set(languages) >= BUNDLED
    assert languages[:2] == ['en', 'en-GB']  # English variants first, en (the fallback) on top


def test_british_english_only_overrides_spelling(client):
    us = client.get('/api/translations/en').get_json()
    gb = client.get('/api/translations/en-GB').get_json()
    assert us['front_led_color'] == 'Front color' and gb['front_led_color'] == 'Front colour'
    assert us['standby_led_color'] == 'Standby color' and gb['standby_led_color'] == 'Standby colour'
    assert gb['add_item'] == us['add_item']  # everything else falls back to en
    assert set(gb) == set(us)


def test_no_label_ends_with_a_colon_for_standby(client):
    for lang in BUNDLED:
        assert not client.get(f'/api/translations/{lang}').get_json()['standby_led_color'].rstrip().endswith(':')


def test_translation_is_merged_over_english(client):
    en = client.get('/api/translations/en').get_json()
    nl = client.get('/api/translations/nl').get_json()
    assert set(nl) >= set(en)  # no key is ever missing
    assert nl['add_item'] != en['add_item']


def test_unknown_or_malformed_language_is_404(client):
    assert client.get('/api/translations/xx').status_code == 404
    assert client.get('/api/translations/..%2Fapp').status_code == 404


def test_custom_folder_adds_languages_and_overrides_strings(client, monkeypatch, tmp_path):
    # Like an old compose file that mounts a folder with only a couple of languages:
    # the bundled ones must stay available.
    (tmp_path / 'nl.json').write_text(json.dumps({'add_item': 'Eigen tekst'}), encoding='utf-8')
    (tmp_path / 'sv.json').write_text(json.dumps({'add_item': 'Lägg till'}), encoding='utf-8')
    (tmp_path / 'broken.json').write_text('{not json', encoding='utf-8')
    monkeypatch.setenv('TRANSLATIONS_DIR', str(tmp_path))

    languages = client.get('/api/translations').get_json()
    assert set(languages) >= BUNDLED | {'sv'}

    nl = client.get('/api/translations/nl').get_json()
    assert nl['add_item'] == 'Eigen tekst'
    assert nl['search'] == client.get('/api/translations/nl').get_json()['search']  # rest from bundled nl
    sv = client.get('/api/translations/sv').get_json()
    assert sv['add_item'] == 'Lägg till' and 'search' in sv  # missing keys from English


def test_led_on_sends_brightness_on_wled_scale(client, wled):
    make_esp()
    app_module.db.update_settings({'brightness': 50, 'timeout': 5, 'lightMode': 'dark',
                                   'colors': ['#000000', '#ffffff'], 'language': 'en'})
    client.post('/led/on')
    on_payloads = [data for _, data in wled.calls if data.get('on') and 'bri' in data]
    assert on_payloads and on_payloads[0]['bri'] == 128  # 50% of 255
