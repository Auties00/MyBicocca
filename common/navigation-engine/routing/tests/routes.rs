use navigation_core::GridSource;
use navigation_format::{Building, Geometry, Level, Room, Semantics};
use navigation_routing::*;

/// Two floors of a 30 m corridor (y 0-3), stairs at x 0-2, a lift at x 28-30, and on floor 1 a
/// room (y 3-9) whose two doors would make a shortcut if rooms were free to cross. Floor 2's
/// lift is walled in, as plans draw shafts, with no door.
fn building() -> Building {
    let corridor = |stairs: &str| format!("{stairs}4s52c4l");
    let mut rows1 = vec![corridor(""); 6];
    // y 3-9: walls with doors at x 5 and x 25 into a room between them.
    rows1.push("10.2r38.2r8.".into());
    rows1.extend(vec!["10.42r8.".to_string(); 11]);
    let grid = |floor, rows: Vec<String>| GridSource {
        floor,
        x0: 0.0,
        y0: 0.0,
        cell: 0.5,
        width: 60,
        rows,
    };
    Building {
        geometry: Some(Geometry {
            levels: vec![
                Level {
                    floor: 1,
                    name: "1".into(),
                    elevation_m: 4.9,
                },
                Level {
                    floor: 2,
                    name: "2".into(),
                    elevation_m: 9.8,
                },
            ],
            grids: vec![grid(1, rows1), grid(2, vec!["4s51c1.4l".to_string(); 6])],
        }),
        semantics: Some(Semantics {
            rooms: vec![Room {
                code: "1001".into(),
                floor: 1,
                x: 15.0,
                y: 6.0,
                category: String::new(),
            }],
        }),
        references: None,
    }
}

fn router() -> Router {
    Router::new(&building(), RouteConfig::default()).unwrap()
}

fn at(floor: i32, x: f64, y: f64) -> Place {
    Place::Point { floor, x, y }
}

#[test]
fn along_one_corridor_is_a_straight_line() {
    let r = router()
        .route(&at(1, 3.0, 1.5), &at(1, 26.0, 1.5), RouteOptions::default())
        .unwrap();
    assert_eq!(r.legs.len(), 1);
    assert!((r.length_m - 23.0).abs() < 0.6, "{}", r.length_m);
    assert_eq!(
        r.steps,
        [Step::Walk { metres: 23 }, Step::Arrive { room: None }]
    );
}

#[test]
fn up_one_floor_takes_the_stairs_nearby() {
    let r = router()
        .route(&at(1, 6.0, 1.5), &at(2, 6.0, 1.5), RouteOptions::default())
        .unwrap();
    assert_eq!(r.legs.iter().map(|l| l.floor).collect::<Vec<_>>(), [1, 2]);
    assert!(
        r.steps.contains(&Step::Stairs { floors: 1 }),
        "{:?}",
        r.steps
    );
    assert!(r.legs[0].points.last().unwrap().0 < 2.0);
}

#[test]
fn step_free_takes_the_lift() {
    let opt = RouteOptions { step_free: true };
    let r = router()
        .route(&at(1, 6.0, 1.5), &at(2, 6.0, 1.5), opt)
        .unwrap();
    assert!(
        r.steps.contains(&Step::Lift { to_floor: 2 }),
        "{:?}",
        r.steps
    );
    assert!(r.legs[0].points.last().unwrap().0 > 28.0);
}

#[test]
fn a_room_is_entered_by_its_door_and_ends_the_route() {
    let r = router()
        .route(
            &at(1, 3.0, 1.5),
            &Place::Room("1001".into()),
            RouteOptions::default(),
        )
        .unwrap();
    assert_eq!(
        r.steps.last(),
        Some(&Step::Arrive {
            room: Some("1001".into())
        })
    );
    // Through the door at x 5, never through a wall.
    let p = &r.legs[0].points;
    assert!(
        p.iter()
            .any(|q| (q.0 - 5.25).abs() < 1.0 && q.1 > 2.5 && q.1 < 4.0),
        "{p:?}"
    );
}

#[test]
fn rooms_are_not_shortcuts() {
    // From the door at x 5 to the door at x 25 the corridor wins over crossing the room.
    let r = router()
        .route(
            &at(1, 5.25, 2.5),
            &at(1, 25.25, 2.5),
            RouteOptions::default(),
        )
        .unwrap();
    assert!(
        r.legs[0].points.iter().all(|q| q.1 < 3.0),
        "{:?}",
        r.legs[0].points
    );
}

#[test]
fn the_same_question_gives_the_same_route() {
    let a = router()
        .route(&at(1, 4.0, 0.5), &at(2, 20.0, 2.5), RouteOptions::default())
        .unwrap();
    let b = router()
        .route(&at(1, 4.0, 0.5), &at(2, 20.0, 2.5), RouteOptions::default())
        .unwrap();
    assert_eq!(a, b);
}

#[test]
fn unknown_rooms_and_floors_are_errors() {
    let r = router();
    assert_eq!(
        r.route(
            &Place::Room("9999".into()),
            &at(1, 3.0, 1.5),
            RouteOptions::default()
        ),
        Err(RouteError::UnknownRoom("9999".into()))
    );
    assert_eq!(
        r.route(&at(7, 3.0, 1.5), &at(1, 3.0, 1.5), RouteOptions::default()),
        Err(RouteError::UnknownFloor(7))
    );
}

#[test]
fn two_floors_up_is_one_step() {
    let grid = |floor| GridSource {
        floor,
        x0: 0.0,
        y0: 0.0,
        cell: 0.5,
        width: 60,
        rows: vec!["4s52c4l".into(); 6],
    };
    let b = Building {
        geometry: Some(Geometry {
            levels: vec![],
            grids: vec![grid(1), grid(2), grid(3)],
        }),
        ..Default::default()
    };
    let r = Router::new(&b, RouteConfig::default()).unwrap();
    let up = r
        .route(&at(1, 6.0, 1.5), &at(3, 6.0, 1.5), RouteOptions::default())
        .unwrap();
    assert_eq!(
        up.steps
            .iter()
            .filter(|s| matches!(s, Step::Stairs { .. }))
            .collect::<Vec<_>>(),
        [&Step::Stairs { floors: 2 }]
    );
    let lift = r
        .route(
            &at(1, 6.0, 1.5),
            &at(3, 6.0, 1.5),
            RouteOptions { step_free: true },
        )
        .unwrap();
    assert_eq!(
        lift.steps
            .iter()
            .filter(|s| matches!(s, Step::Lift { .. }))
            .collect::<Vec<_>>(),
        [&Step::Lift { to_floor: 3 }]
    );
}
