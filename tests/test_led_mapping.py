"""LED number -> WLED strip index mapping and lighting behaviour."""
import app as app_module
import db
from conftest import make_esp, make_item


def esp_dict(**overrides):
    esp = {'rows': 9, 'cols': 5, 'start_top': 'Top', 'start_left': 'Left',
           'serpentine_direction': 'Horizontal', 'row_layout': '', 'locate_colors': ''}
    esp.update(overrides)
    return esp


def test_led_number_maps_directly_to_strip_index():
    # The UI numbers cells in strip order, so LED n is strip index n-1
    assert app_module.position_optimization([1, 2, 3], esp_dict()) == [0, 1, 2]


def test_serpentine_bug_report_led6_sits_below_led5():
    # 9 rows x 5 LEDs, horizontal serpentine: LED 6 is strip index 5 (right under LED 5)
    assert app_module.position_optimization([5, 6], esp_dict()) == [4, 5]


def test_mapping_is_independent_of_start_corner_and_direction():
    for start_top in ('Top', 'Bottom'):
        for start_left in ('Left', 'Right'):
            for direction in ('Horizontal', 'Vertical'):
                esp = esp_dict(start_top=start_top, start_left=start_left, serpentine_direction=direction)
                assert app_module.position_optimization([1, 45], esp) == [0, 44]


def test_out_of_range_positions_are_dropped():
    assert app_module.position_optimization([0, 1, 45, 46, 100], esp_dict()) == [0, 44]


def test_custom_row_layout_bounds_use_drawer_total():
    esp = esp_dict(rows=7, cols=6, row_layout='6,6,6,6,6,3,3')  # 36 drawers, not 42
    assert app_module.position_optimization([36, 37, 42], esp) == [35]


def test_locate_lights_selected_leds_with_global_colour(client, wled):
    make_esp()
    item_id = make_item(position='[5, 6]')
    resp = client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert resp.status_code == 200
    settings_colour = db.read_settings()['colors'][1]
    assert wled.lit() == [(4, settings_colour[1:]), (5, settings_colour[1:])]


def _set_colours(standby='#000000', front='#00ff00', back='#0000ff'):
    db.update_settings({'brightness': 100, 'timeout': 5, 'lightMode': 'dark',
                        'colors': [standby, front, back], 'language': 'en'})


def test_front_and_back_items_use_their_global_colour(client, wled):
    _set_colours(front='#00ff00', back='#0000ff')
    make_esp()
    front = make_item(position='[1, 2]', placement='front')
    back = make_item(name='Back part', position='[3]', placement='back')
    client.post(f'/api/items/{front}', data={'action': 'locate'})
    assert wled.lit() == [(0, '00ff00'), (1, '00ff00')]
    wled.calls.clear()
    client.post(f'/api/items/{back}', data={'action': 'locate'})
    assert wled.lit() == [(2, '0000ff')]


def test_item_colour_overrides_front_back_colour(client, wled):
    _set_colours(back='#0000ff')
    make_esp()
    item_id = make_item(position='[4]', placement='back', locate_color='#ff8800')
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert wled.lit() == [(3, 'ff8800')]


def test_old_two_colour_settings_get_a_default_back_colour(client, wled):
    db.update_settings({'brightness': 100, 'timeout': 5, 'lightMode': 'dark',
                        'colors': ['#000000', '#00ff00'], 'language': 'en'})
    assert db.read_settings()['colors'] == ['#000000', '#00ff00', db.DEFAULT_BACK_COLOR]
    make_esp()
    item_id = make_item(position='[1]', placement='back')
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert wled.lit() == [(0, db.DEFAULT_BACK_COLOR[1:])]


def test_test_lights_uses_requested_placement_and_colour(client, wled):
    _set_colours(back='#0000ff')
    make_esp()
    assert client.post('/test_lights?placement=back', json={'10.0.0.5': [2]}).status_code == 200
    assert wled.lit() == [(1, '0000ff')]
    wled.calls.clear()
    app_module.app.previous_positions = []  # same LEDs twice would toggle them off
    assert client.post('/test_lights?color=%23123456', json={'10.0.0.5': [2]}).status_code == 200
    assert wled.lit() == [(1, '123456')]
    assert client.post('/test_lights?placement=side', json={'10.0.0.5': [2]}).status_code == 400


def test_item_api_validates_placement_and_colour(client):
    make_esp()
    base = {'name': 'Cap', 'link': '', 'image': '', 'position': '[1]', 'quantity': 1, 'ip': '10.0.0.5', 'tags': '[]'}
    assert client.post('/api/items', json={**base, 'placement': 'middle'}).status_code == 400
    assert client.post('/api/items', json={**base, 'locate_color': 'red'}).status_code == 400
    created = client.post('/api/items', json={**base, 'placement': 'back', 'locate_color': '#ABCDEF'}).get_json()
    item = db.get_item(created['id'])
    assert (item['placement'], item['locate_color']) == ('back', '#abcdef')
    created = client.post('/api/items', json=base).get_json()
    assert db.get_item(created['id'])['placement'] == 'front'


def _pulse_settings(pulse_empty=True, pulse_color='#ff0000', timeout=1):
    db.update_settings({'brightness': 100, 'timeout': timeout, 'lightMode': 'dark',
                        'colors': ['#000000', '#00ff00', '#0000ff'], 'language': 'en',
                        'pulse_empty': pulse_empty, 'pulse_color': pulse_color})


def _colours_sent(wled):
    """Colour of LED payloads in order (first colour of each per-LED payload)."""
    return [data['seg']['i'][1] for _, data in wled.calls
            if data.get('on') and isinstance(data.get('seg'), dict) and data['seg'].get('i')
            and len(data['seg']['i']) < 10]


def test_out_of_stock_item_uses_its_colour_and_pulses(client, wled):
    _pulse_settings(pulse_color='#ff0000', timeout=1)  # 1 s = 2 pulse steps
    make_esp()
    item_id = make_item(position='[2]', quantity=0)
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert wled.lit() == [(1, '00ff00')]                       # normal front colour, not red
    assert _colours_sent(wled) == ['00ff00', 'ff0000', '00ff00']  # lit, pulse, back to normal
    assert wled.calls[-1][1]['seg']['i'][1] == '000000'          # then off after the timeout


def test_out_of_stock_pulse_can_be_turned_off(client, wled):
    _pulse_settings(pulse_empty=False)
    make_esp()
    item_id = make_item(position='[2]', quantity=0)
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert _colours_sent(wled) == ['00ff00']


def test_items_in_stock_never_pulse(client, wled):
    _pulse_settings()
    make_esp()
    item_id = make_item(position='[2]', quantity=3)
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert _colours_sent(wled) == ['00ff00']


def test_pulse_stops_when_a_newer_locate_arrives(client, wled, monkeypatch):
    _pulse_settings(timeout=60)
    monkeypatch.setattr(app_module, 'wait_or_interrupt', lambda seconds: True)  # newer job queued
    make_esp()
    item_id = make_item(position='[2]', quantity=0)
    client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert _colours_sent(wled) == ['00ff00']


def test_pulse_settings_are_saved_and_validated(client):
    good = {'brightness': 100, 'timeout': 5, 'lightMode': 'dark', 'colors': ['#000000', '#00ff00', '#0000ff'],
            'language': 'en', 'pulse_empty': False, 'pulse_color': '#FFAA00'}
    assert client.post('/api/settings', json=good).status_code == 200
    settings = client.get('/api/settings').get_json()
    assert settings['pulse_empty'] is False and settings['pulse_color'] == '#ffaa00'
    assert client.post('/api/settings', json={**good, 'pulse_color': 'orange'}).status_code == 400
    # Older clients that do not send the pulse fields get the defaults
    legacy = {k: v for k, v in good.items() if not k.startswith('pulse')}
    assert client.post('/api/settings', json=legacy).status_code == 200
    settings = client.get('/api/settings').get_json()
    assert settings['pulse_empty'] is True and settings['pulse_color'] == db.DEFAULT_PULSE_COLOR


def test_locate_without_matching_esp_returns_404(client, wled):
    item_id = make_item(ip='10.9.9.9')
    resp = client.post(f'/api/items/{item_id}', data={'action': 'locate'})
    assert resp.status_code == 404
    assert wled.calls == []


def test_locate_resolves_items_that_reference_esp_by_name(client, wled):
    make_esp(name='Workshop', ip='10.0.0.7')
    item_id = make_item(ip='Workshop', position='[3]')
    assert client.post(f'/api/items/{item_id}', data={'action': 'locate'}).status_code == 200
    assert wled.calls[0][0] == '10.0.0.7'
