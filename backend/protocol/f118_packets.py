"""F1 2018 UDP decoder for the player's telemetry and status."""

from dataclasses import dataclass
from struct import Struct

from .f124_packets import PlayerStatusData, PlayerTelemetryData

HEADER = Struct("<HBBQfIB")
HEADER_SIZE = HEADER.size
NUM_CARS = 20
CAR_TELEMETRY = Struct("<HBbBBbHBB4H4H4HH4f")
CAR_STATUS = Struct("<5B2f2HBb16xfB12x")


@dataclass(frozen=True)
class PacketHeader:
    session_time: float
    player_car_index: int


def _unpack_player(data, packet_id, layout, trailer_size=0):
    if len(data) != HEADER_SIZE + NUM_CARS * layout.size + trailer_size:
        raise ValueError("Invalid F1 2018 packet length")
    packet_format, version, actual_id, _, session_time, _, player = HEADER.unpack_from(data)
    if (packet_format, version, actual_id) != (2018, 1, packet_id):
        raise ValueError("Invalid F1 2018 packet header")
    if not 0 <= player < NUM_CARS:
        raise ValueError("F1 2018 packet has no player car")
    header = PacketHeader(session_time, player)
    return header, layout.unpack_from(data, HEADER_SIZE + player * layout.size)


def unpack_player_telemetry(data):
    header, fields = _unpack_player(data, 6, CAR_TELEMETRY, trailer_size=4)
    speed, throttle, steer, brake, clutch, gear, rpm, drs, rev_lights = fields[:9]
    return header, PlayerTelemetryData(
        speed=speed,
        throttle=throttle / 100,
        steer=steer / 100,
        brake=brake / 100,
        clutch=clutch,
        gear=gear,
        engine_rpm=rpm,
        drs=drs,
        rev_lights_percent=rev_lights,
        rev_lights_bit_value=0,
        brakes_temperature=fields[9:13],
        tyres_surface_temperature=fields[13:17],
        tyres_inner_temperature=fields[17:21],
        engine_temperature=fields[21],
        tyres_pressure=fields[22:26],
        surface_type=(0, 0, 0, 0),
    )


def unpack_player_status(data):
    header, fields = _unpack_player(data, 7, CAR_STATUS)
    fuel, capacity, max_rpm, idle_rpm, gears, drs, energy, mode = fields[5:]
    return header, PlayerStatusData(
        max_rpm=max_rpm,
        idle_rpm=idle_rpm,
        max_gears=gears,
        drs_allowed=int(drs == 1),
        drs_activation_distance=0,
        ers_store_energy=energy,
        ers_deploy_mode=mode,
        fuel_in_tank=fuel,
        fuel_capacity=capacity,
        fuel_remaining_laps=0.0,
    )
